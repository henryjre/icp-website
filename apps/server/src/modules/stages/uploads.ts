import { prisma } from "../../lib/prisma.js";
import { removeObject } from "../../lib/s3.js";

// Unsaved uploads get a day: stage drafts live only in the open tab, so nothing legitimate claims a file later than that.
export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
const BATCH = 500;
const SWEEP_EVERY_MS = 60 * 60 * 1000;

// Deletes stage files that were uploaded but never saved to a record. Safe on every server instance at once:
// SKIP LOCKED hands each row to one sweeper, and skips rows a save is claiming right now.
export async function sweepPendingUploads(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - PENDING_TTL_MS);
  let removed = 0;
  for (;;) {
    const rows = await prisma.$queryRaw<{ s3Key: string }[]>`
      DELETE FROM "PendingUpload" WHERE "s3Key" IN (
        SELECT "s3Key" FROM "PendingUpload" WHERE "createdAt" < ${cutoff} LIMIT ${BATCH} FOR UPDATE SKIP LOCKED
      ) RETURNING "s3Key"`;
    if (!rows.length) return removed;
    const failed = (
      await Promise.all(
        rows.map(({ s3Key }) =>
          removeObject(s3Key).then(
            () => null,
            (error) => (console.error(`Failed to remove unsaved upload ${s3Key}`, error), s3Key),
          ),
        ),
      )
    ).filter((k): k is string => k !== null);
    // Put failures back for the next run; createdAt = cutoff keeps this run from picking them up again.
    if (failed.length) {
      await prisma.pendingUpload.createMany({ data: failed.map((s3Key) => ({ s3Key, createdAt: cutoff })), skipDuplicates: true });
    }
    removed += rows.length - failed.length;
    if (rows.length < BATCH) return removed;
  }
}

export function scheduleUploadSweep() {
  const run = () =>
    sweepPendingUploads()
      .then((n) => n > 0 && console.log(`Removed ${n} unsaved stage upload(s)`))
      .catch((error) => console.error("Stage upload sweep failed", error));
  void run();
  setInterval(run, SWEEP_EVERY_MS).unref();
}
