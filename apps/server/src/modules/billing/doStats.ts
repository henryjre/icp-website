import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { env } from "../../config/env.js";

export interface DoStats {
  cpuPercent: number;
  ramUsedBytes: number;
  ramTotalBytes: number;
  diskUsedBytes: number;
  diskTotalBytes: number;
  spacesUsedBytes: number;
}

export type DoStatsFetchImpl = () => Promise<DoStats>;

const CACHE_TTL_MS = 45_000;
// Past the TTL but within this window, the last value is served at once while a refresh runs behind it.
const STALE_MS = 10 * 60_000;
// One deadline for the whole DigitalOcean + Spaces round, so a slow API can't hold the request open.
const FETCH_TIMEOUT_MS = 10_000;

let cache: { value: DoStats; fetchedAt: number } | null = null;
let inFlight: Promise<DoStats> | null = null;

/**
 * Test-only escape hatch: clears the in-memory cache so each test can start
 * from a clean slate. Never call this from production code paths.
 */
export function __resetDoStatsCacheForTest(): void {
  cache = null;
  inFlight = null;
}

/**
 * Returns the latest DigitalOcean infrastructure stats, served from an
 * in-memory cache when the cached value is still within the TTL window.
 *
 * This function intentionally contains NO I/O itself — it only decides
 * whether the cache is fresh and, if not, delegates to `fetchImpl` (which
 * defaults to the real DO API + Spaces calls in `fetchDoStatsFromDigitalOcean`).
 * This separation is what makes the caching behavior cheaply and
 * deterministically testable via dependency injection.
 */
export async function getCachedDoStats(
  options: { fetchImpl?: DoStatsFetchImpl } = {},
): Promise<DoStats> {
  const fetchImpl = options.fetchImpl ?? fetchDoStatsFromDigitalOcean;

  const age = cache ? Date.now() - cache.fetchedAt : Infinity;
  if (cache && age < CACHE_TTL_MS) return cache.value;

  // Concurrent callers share one refresh.
  inFlight ??= fetchImpl()
    .then((value) => {
      cache = { value, fetchedAt: Date.now() };
      return value;
    })
    .finally(() => {
      inFlight = null;
    });

  if (cache && age < STALE_MS) {
    inFlight.catch(() => {}); // a failed background refresh keeps the stale value; the next call retries
    return cache.value;
  }
  return inFlight;
}

// ---------------------------------------------------------------------------
// Real I/O: DigitalOcean API + Spaces calls (not exercised by unit tests).
//
// NOTE for verification against a real DO account — see task report for the
// full rationale. Summary of calls made here:
//   1. GET https://api.digitalocean.com/v2/droplets/{DO_DROPLET_ID}
//      -> droplet.size.memory (MB) and droplet.size.disk (GB) for totals.
//   2. GET https://api.digitalocean.com/v2/monitoring/metrics/droplet/cpu
//      and .../memory_total, .../memory_available, .../filesystem_size,
//      .../filesystem_free  (query params: host_id=<droplet id>,
//      start=<now-5m>, end=<now>), taking the most recent data point of
//      each series.
//   3. S3-compatible ListObjectsV2 against the Spaces bucket (env.S3_BUCKET),
//      reusing the same endpoint/region/credentials pattern as lib/s3.ts,
//      summing `Size` across all pages.
// ---------------------------------------------------------------------------

const DO_API_BASE = "https://api.digitalocean.com/v2";

// Dedicated S3 client for Spaces usage accounting. Mirrors the construction
// in lib/s3.ts exactly (same env vars), but is kept local to this module
// rather than imported from lib/s3.ts, since lib/s3.ts does not export its
// client instance (only higher-level helpers scoped to presigned URLs for
// the billing object-storage use case). Same bucket (env.S3_BUCKET) is
// reused per the plan's guidance — no separate DO_SPACES_BUCKET env var.
const spacesClient = new S3Client({
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  },
  forcePathStyle: false,
});

async function doApiGet(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`${DO_API_BASE}${path}`, {
    signal,
    headers: {
      Authorization: `Bearer ${env.DO_API_TOKEN}`,
    },
  });

  if (!response.ok) {
    // Never include response body or token in the thrown error — DO error
    // payloads could echo back request details, and we must not risk
    // leaking anything sensitive to callers/logs downstream.
    throw new Error(`DigitalOcean API request failed with status ${response.status}`);
  }

  return response.json();
}

function latestMetricValue(metricsResponse: unknown): number | null {
  // Shape (per DO monitoring API docs): { data: { result: [ { values: [[ts, "value"], ...] } ] } }
  const result = (metricsResponse as any)?.data?.result;
  if (!Array.isArray(result) || result.length === 0) return null;

  const values = result[0]?.values;
  if (!Array.isArray(values) || values.length === 0) return null;

  const lastPoint = values[values.length - 1];
  const raw = lastPoint?.[1];
  const parsed = typeof raw === "string" ? Number.parseFloat(raw) : Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

async function fetchDropletMetric(metricName: string, dropletId: string, signal: AbortSignal): Promise<number | null> {
  const end = Math.floor(Date.now() / 1000);
  const start = end - 300; // last 5 minutes, take the most recent point
  const query = new URLSearchParams({
    host_id: dropletId,
    start: String(start),
    end: String(end),
  });

  const response = await doApiGet(`/monitoring/metrics/droplet/${metricName}?${query.toString()}`, signal);
  return latestMetricValue(response);
}

/**
 * DigitalOcean's `cpu` metric returns one series PER MODE (idle, iowait,
 * irq, nice, softirq, steal, system, user), each a cumulative counter of
 * CPU-seconds since boot — not a ready-made percentage. Usage is the rate
 * of non-idle time over an interval: sum every mode's value at two points,
 * then (total_delta - idle_delta) / total_delta.
 */
async function fetchCpuUsagePercent(dropletId: string, signal: AbortSignal): Promise<number | null> {
  const end = Math.floor(Date.now() / 1000);
  const start = end - 300;
  const query = new URLSearchParams({
    host_id: dropletId,
    start: String(start),
    end: String(end),
  });

  const response = (await doApiGet(`/monitoring/metrics/droplet/cpu?${query.toString()}`, signal)) as any;
  const result = response?.data?.result;
  if (!Array.isArray(result) || result.length === 0) return null;

  let firstTotal = 0;
  let lastTotal = 0;
  let firstIdle = 0;
  let lastIdle = 0;

  for (const series of result) {
    const values = series?.values;
    if (!Array.isArray(values) || values.length < 2) continue;

    const firstRaw = values[0]?.[1];
    const lastRaw = values[values.length - 1]?.[1];
    const first = typeof firstRaw === "string" ? Number.parseFloat(firstRaw) : Number(firstRaw);
    const last = typeof lastRaw === "string" ? Number.parseFloat(lastRaw) : Number(lastRaw);
    if (!Number.isFinite(first) || !Number.isFinite(last)) continue;

    firstTotal += first;
    lastTotal += last;
    if (series?.metric?.mode === "idle") {
      firstIdle = first;
      lastIdle = last;
    }
  }

  const totalDelta = lastTotal - firstTotal;
  const idleDelta = lastIdle - firstIdle;
  if (totalDelta <= 0) return null;

  const usagePercent = ((totalDelta - idleDelta) / totalDelta) * 100;
  return Math.min(100, Math.max(0, usagePercent));
}

async function fetchSpacesUsedBytes(signal: AbortSignal): Promise<number> {
  let totalBytes = 0;
  let continuationToken: string | undefined;

  do {
    const page = await spacesClient.send(
      new ListObjectsV2Command({
        Bucket: env.S3_BUCKET,
        ContinuationToken: continuationToken,
      }),
      { abortSignal: signal },
    );

    for (const object of page.Contents ?? []) {
      totalBytes += object.Size ?? 0;
    }

    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);

  return totalBytes;
}

export async function fetchDoStatsFromDigitalOcean(): Promise<DoStats> {
  const dropletId = env.DO_DROPLET_ID;
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);

  const [droplet, cpuPercent, memoryTotalBytes, memoryAvailableBytes, diskTotalBytes, diskFreeBytes, spacesUsedBytes] =
    await Promise.all([
      doApiGet(`/droplets/${dropletId}`, signal),
      fetchCpuUsagePercent(dropletId, signal),
      fetchDropletMetric("memory_total", dropletId, signal),
      fetchDropletMetric("memory_available", dropletId, signal),
      fetchDropletMetric("filesystem_size", dropletId, signal),
      fetchDropletMetric("filesystem_free", dropletId, signal),
      fetchSpacesUsedBytes(signal),
    ]);

  const size = (droplet as any)?.droplet?.size;
  const ramTotalBytes = memoryTotalBytes ?? (typeof size?.memory === "number" ? size.memory * 1024 * 1024 : 0);
  const diskTotalBytesFinal = diskTotalBytes ?? (typeof size?.disk === "number" ? size.disk * 1024 * 1024 * 1024 : 0);

  const ramUsedBytes = memoryAvailableBytes !== null ? Math.max(ramTotalBytes - memoryAvailableBytes, 0) : 0;
  const diskUsedBytes = diskFreeBytes !== null ? Math.max(diskTotalBytesFinal - diskFreeBytes, 0) : 0;

  return {
    cpuPercent: cpuPercent ?? 0,
    ramUsedBytes,
    ramTotalBytes,
    diskUsedBytes,
    diskTotalBytes: diskTotalBytesFinal,
    spacesUsedBytes,
  };
}
