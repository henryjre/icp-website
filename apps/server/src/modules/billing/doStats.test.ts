import test from "node:test";
import assert from "node:assert/strict";
import { getCachedDoStats, __resetDoStatsCacheForTest } from "./doStats.js";

test("getCachedDoStats returns cached value within TTL without refetching", async () => {
  __resetDoStatsCacheForTest();
  let fetchCount = 0;
  const first = await getCachedDoStats({
    fetchImpl: async () => {
      fetchCount++;
      return {
        cpuPercent: 10,
        ramUsedBytes: 1,
        ramTotalBytes: 2,
        diskUsedBytes: 1,
        diskTotalBytes: 2,
        spacesUsedBytes: 1,
      };
    },
  });
  const second = await getCachedDoStats({
    fetchImpl: async () => {
      fetchCount++;
      return {
        cpuPercent: 99,
        ramUsedBytes: 1,
        ramTotalBytes: 2,
        diskUsedBytes: 1,
        diskTotalBytes: 2,
        spacesUsedBytes: 1,
      };
    },
  });
  assert.equal(fetchCount, 1);
  assert.equal(first.cpuPercent, 10);
  assert.equal(second.cpuPercent, 10);
});

test("getCachedDoStats refetches after cache is reset", async () => {
  __resetDoStatsCacheForTest();
  let fetchCount = 0;
  const makeStats = (cpuPercent: number) => ({
    cpuPercent,
    ramUsedBytes: 1,
    ramTotalBytes: 2,
    diskUsedBytes: 1,
    diskTotalBytes: 2,
    spacesUsedBytes: 1,
  });

  const first = await getCachedDoStats({
    fetchImpl: async () => {
      fetchCount++;
      return makeStats(10);
    },
  });

  __resetDoStatsCacheForTest();

  const second = await getCachedDoStats({
    fetchImpl: async () => {
      fetchCount++;
      return makeStats(42);
    },
  });

  assert.equal(fetchCount, 2);
  assert.equal(first.cpuPercent, 10);
  assert.equal(second.cpuPercent, 42);
});

test("getCachedDoStats propagates fetchImpl errors without poisoning the cache permanently", async () => {
  __resetDoStatsCacheForTest();

  await assert.rejects(
    getCachedDoStats({
      fetchImpl: async () => {
        throw new Error("DO API unreachable");
      },
    }),
  );

  const recovered = await getCachedDoStats({
    fetchImpl: async () => ({
      cpuPercent: 55,
      ramUsedBytes: 1,
      ramTotalBytes: 2,
      diskUsedBytes: 1,
      diskTotalBytes: 2,
      spacesUsedBytes: 1,
    }),
  });

  assert.equal(recovered.cpuPercent, 55);
});

test("getCachedDoStats serves the stale value while one shared refresh runs", async (t) => {
  __resetDoStatsCacheForTest();
  const makeStats = (cpuPercent: number) => ({
    cpuPercent,
    ramUsedBytes: 1,
    ramTotalBytes: 2,
    diskUsedBytes: 1,
    diskTotalBytes: 2,
    spacesUsedBytes: 1,
  });
  await getCachedDoStats({ fetchImpl: async () => makeStats(10) });

  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 60_000 }); // past the 45s TTL, inside the stale window
  let fetchCount = 0;
  let release!: () => void;
  const slow = async () => {
    fetchCount++;
    await new Promise<void>((resolve) => (release = resolve));
    return makeStats(77);
  };
  const [a, b] = await Promise.all([getCachedDoStats({ fetchImpl: slow }), getCachedDoStats({ fetchImpl: slow })]);
  assert.equal(a.cpuPercent, 10);
  assert.equal(b.cpuPercent, 10);
  assert.equal(fetchCount, 1);

  release();
  await new Promise((resolve) => setImmediate(resolve));
  const fresh = await getCachedDoStats({ fetchImpl: slow });
  assert.equal(fresh.cpuPercent, 77);
  assert.equal(fetchCount, 1);
});
