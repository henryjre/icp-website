import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { isMaintenanceModeOn, setMaintenanceMode } from "./killSwitch.js";

test("setMaintenanceMode toggles flag file existence", async () => {
  const flagPath = path.join(os.tmpdir(), `maint-test-${Date.now()}.flag`);
  const original = process.env.MAINTENANCE_FLAG_PATH;
  process.env.MAINTENANCE_FLAG_PATH = flagPath;
  try {
    assert.equal(await isMaintenanceModeOn(), false);
    await setMaintenanceMode(true);
    assert.equal(await isMaintenanceModeOn(), true);
    await setMaintenanceMode(false);
    assert.equal(await isMaintenanceModeOn(), false);
  } finally {
    if (original === undefined) {
      delete process.env.MAINTENANCE_FLAG_PATH;
    } else {
      process.env.MAINTENANCE_FLAG_PATH = original;
    }
  }
});
