import fs from "node:fs";
import { env } from "../../config/env.js";

/**
 * Path to the maintenance flag file nginx and this module both check.
 *
 * Read from `process.env` (not the cached `env` object) so tests can
 * override it at runtime with a temp path, mirroring the pattern used by
 * `cron.ts`'s `shouldRunOnThisWorker`. Falls back to the parsed env default
 * (which itself defaults to the production path under
 * `/opt/icp-website/shared/`) when no override is set.
 */
function getFlagPath(): string {
  return process.env.MAINTENANCE_FLAG_PATH ?? env.MAINTENANCE_FLAG_PATH;
}

/**
 * True iff the production kill switch is currently engaged, i.e. the flag
 * file exists. nginx performs the equivalent check independently (via
 * `if (-f ...)`) so the site is blocked even if the API itself is down.
 */
export async function isMaintenanceModeOn(): Promise<boolean> {
  try {
    await fs.promises.access(getFlagPath());
    return true;
  } catch {
    return false;
  }
}

/**
 * Engages or disengages the kill switch by creating/removing the flag file.
 */
export async function setMaintenanceMode(on: boolean): Promise<void> {
  const flagPath = getFlagPath();
  if (on) {
    await fs.promises.writeFile(flagPath, "");
  } else {
    await fs.promises.rm(flagPath, { force: true });
  }
}
