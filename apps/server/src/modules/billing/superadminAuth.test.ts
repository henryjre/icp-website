import test from "node:test";
import assert from "node:assert/strict";
import { verifySuperadminCredentials } from "./superadminAuth.js";

test("verifySuperadminCredentials rejects wrong password", async () => {
  const ok = await verifySuperadminCredentials("wrong@example.com", "wrong");
  assert.equal(ok, false);
});
