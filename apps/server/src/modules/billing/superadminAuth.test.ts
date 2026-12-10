import test from "node:test";
import assert from "node:assert/strict";
import { verifySuperadminCredentials } from "./superadminAuth.js";

test("verifySuperadminCredentials rejects wrong password", async () => {
  const ok = await verifySuperadminCredentials("wrong@example.com", "wrong");
  assert.equal(ok, false);
});

test("verifySuperadminCredentials checks the plain-text SUPERADMIN_PASSWORD", async () => {
  const { env } = await import("../../config/env.js");
  assert.equal(await verifySuperadminCredentials(env.SUPERADMIN_EMAIL, env.SUPERADMIN_PASSWORD), true);
  assert.equal(await verifySuperadminCredentials(env.SUPERADMIN_EMAIL, `${env.SUPERADMIN_PASSWORD}x`), false);
});
