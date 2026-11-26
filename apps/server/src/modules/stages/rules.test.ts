process.env.NODE_ENV ??= "test";
for (const [k, v] of Object.entries({
  JWT_ACCESS_SECRET: "x", JWT_REFRESH_SECRET: "x", S3_ENDPOINT: "http://localhost:9000", S3_REGION: "r",
  S3_BUCKET: "b", S3_PUBLIC_BASE_URL: "http://localhost:9000", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s",
})) process.env[k] ??= v;

import test from "node:test";
import assert from "node:assert/strict";

// dynamic import: static imports would run before the env above is set
const { canSaveStage, statusAfterSave, canDeleteStage, statusAfterDelete, keysToRemove, stageKeyPrefix } =
  await import("./rules.js");

test("receiving needs inspection first", () => assert.equal(canSaveStage("DELIVERY_RECEIVING", "Casted", []), false));
test("receiving allowed after inspection", () => assert.equal(canSaveStage("DELIVERY_RECEIVING", "Inspected", ["PRE_DELIVERY_INSPECTION"]), true));
test("legacy Received element can install", () => assert.equal(canSaveStage("INSTALLATION", "Received", []), true));
test("legacy Delivered treated as Received", () => assert.equal(canSaveStage("INSTALLATION", "Delivered", []), true));
test("legacy element can backfill inspection", () => assert.equal(canSaveStage("PRE_DELIVERY_INSPECTION", "Received", []), true));
test("editing inspection keeps Received", () => assert.equal(statusAfterSave("PRE_DELIVERY_INSPECTION", "Received"), "Received"));
test("saving receiving moves to Received", () => assert.equal(statusAfterSave("DELIVERY_RECEIVING", "Inspected"), "Received"));
test("only latest deletable", () => assert.equal(canDeleteStage("PRE_DELIVERY_INSPECTION", ["PRE_DELIVERY_INSPECTION", "DELIVERY_RECEIVING"]), false));
test("delete installation -> Received", () => assert.equal(statusAfterDelete("INSTALLATION", "Installed"), "Received"));
test("delete inspection -> Casted", () => assert.equal(statusAfterDelete("PRE_DELIVERY_INSPECTION", "Inspected"), "Casted"));
test("keysToRemove", () => assert.deepEqual(keysToRemove(["a", "b", "c"], ["b", "d"]), ["a", "c"]));
test("stageKeyPrefix", () => assert.match(stageKeyPrefix("P1", "T1"), /^(development|production)\/projects\/P1\/elements\/T1\/stages\/$/));
test("legacy Received + delete inspection stays Received", () => assert.equal(statusAfterDelete("PRE_DELIVERY_INSPECTION", "Received"), "Received"));
test("legacy Delivered + delete inspection -> Received", () => assert.equal(statusAfterDelete("PRE_DELIVERY_INSPECTION", "Delivered"), "Received"));
