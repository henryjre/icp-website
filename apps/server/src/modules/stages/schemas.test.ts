import test from "node:test";
import assert from "node:assert/strict";
import { formatInstallationLocation } from "@icp/shared";
import { assertKeysUnderPrefix, inspectionBodySchema, installationBodySchema } from "./schemas.js";

const photo = () => ({ s3Key: "k/a.jpg", name: "a.jpg", mimeType: "image/jpeg", sizeBytes: 10 });
const row = (over: object = {}) => ({ batch: "1", quantity: 2, result: "PASSED", ...over });
const body = (rowOver: object = {}, over: object = {}) => ({
  date: "2026-01-02", personName: "Bob", rows: [row(rowOver)], photos: [], pdf: null, ...over,
});
const parsedRow = (rowOver: object) => {
  const r = inspectionBodySchema.safeParse(body(rowOver));
  assert.equal(r.success, true);
  return r.data!.rows[0];
};

test("failed row needs damage", () => assert.equal(inspectionBodySchema.safeParse(body({ result: "FAILED" })).success, false));
test("failed row with damage ok", () => assert.equal(inspectionBodySchema.safeParse(body({ result: "FAILED", observedDamage: "crack" })).success, true));
test("passed row strips repair fields", () => {
  const r = parsedRow({ result: "PASSED", observedDamage: "x", repairDate: "2026-01-03", repairPhotos: [photo()] });
  assert.deepEqual(r.repairPhotos, []);
  assert.equal(r.observedDamage, undefined);
  assert.equal(r.repairDate, undefined);
});
test("pdf must be pdf", () => assert.equal(inspectionBodySchema.safeParse(body({}, { pdf: { ...photo(), mimeType: "image/png" } })).success, false));
test("pdf ok", () => assert.equal(inspectionBodySchema.safeParse(body({}, { pdf: { ...photo(), mimeType: "application/pdf" } })).success, true));
test("11 photos rejected", () => assert.equal(inspectionBodySchema.safeParse(body({}, { photos: Array(11).fill(photo()) })).success, false));
test("foreign key rejected", () =>
  assert.throws(() => assertKeysUnderPrefix(["dev/projects/OTHER/x.jpg"], "dev/projects/P1/elements/T1/stages/"), /does not belong/));
test("own key accepted", () => assertKeysUnderPrefix(["p/x.jpg"], "p/"));
test("location label", () => {
  assert.equal(formatInstallationLocation("CB-12", true), "CB-12E");
  assert.equal(formatInstallationLocation("CB-12", false), "CB-12");
});
test("impossible dates rejected", () => {
  for (const date of ["2026-02-31", "2026-13-01"]) assert.equal(inspectionBodySchema.safeParse(body({}, { date })).success, false);
});
test("installation strips photos and pdf", () => {
  const r = installationBodySchema.safeParse({
    date: "2026-01-02", rows: [{ batch: "1", catchBasinNumber: "5", direction: "N", isEndPart: false }], photos: [photo()], pdf: photo(),
  });
  assert.equal(r.success, true);
  assert.equal("photos" in r.data!, false);
  assert.equal("pdf" in r.data!, false);
});
