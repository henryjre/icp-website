# Element Stage Records Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Pre-Delivery Inspection, Delivery Receiving and Installation records to each precast element, driving its status, with a per-element Summary Sheet (preview + Excel).

**Architecture:** One shared `StageRecord` table (one per element per stage) plus a strict rows table per stage and one shared `StagePhoto` table; PDFs reuse `Document`. Server logic lives in a new `apps/server/src/modules/stages/` module (pure rules + zod schemas + summary builder, all unit-tested; routes on top). The summary is built once on the server and served both as JSON (preview) and `.xlsx` (exceljs), so the two cannot disagree.

**Tech Stack:** Express 4, Prisma 6 / Postgres, zod 3, exceljs 4.4.0 (new), React 18 + React Router 7, `node:test` via `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-11-23-element-stage-records-design.md`

## Global Constraints

- Statuses shown everywhere: `Casted → Inspected → Received → Installed`.
- Zero-downtime migrations: `scripts/check-zero-downtime-migrations.mjs` must pass. No DROP TYPE / DROP COLUMN / RENAME / DELETE FROM / SET NOT NULL on existing columns. **Deviation from spec:** `Delivered` stays in the Postgres enum (cannot be dropped); data is migrated to `Received` and the mapper reports any leftover `Delivered` as `Received`. No code may write `Delivered`.
- `ALTER TYPE ... ADD VALUE` and any use of the new value go in **separate** migration files.
- Writes: `roleGuard("admin", "editor")`. Reads: same guard as the existing element GET route.
- Upload limit 25 MB per file (existing `MAX_UPLOAD_SIZE_BYTES`). Photos: `image/*`, max 10 per photo group (our call). PDFs: `application/pdf` only.
- Dates are date-only `YYYY-MM-DD`; output through `toDateOnly`.
- End-part location label: catch basin number + `E` (e.g. `CB-12` → `CB-12E`), derived from `isEndPart`, never typed.
- Excel: photos are not embedded; a count is shown. "Not yet recorded" for missing stages.
- Element routes follow the progress module's URL style: `/elements/:elementId/stages...` (spec outlined `/projects/:projectId/elements/:elementId/stages`; this matches existing element-scoped routers).

## Review Focus

1. **Forged upload keys:** a PUT whose photo/PDF `s3Key` points at another element's or project's folder must be rejected (400). Pinned in Task 2.
2. **Editing an earlier stage after a later one exists** (fix an inspection typo on a Received element) must save and must not move the status backward. Pinned in Task 2.
3. **Legacy Received elements** (migrated from Delivered, no stage records) must be able to record Installation and to backfill Inspection/Receiving. Pinned in Task 2.
4. **Replacing a record drops photos** (row switched FAILED → PASSED, a photo removed): removed photos' S3 objects are deleted after the DB commit, kept ones are not touched. Pinned in Task 2 (`keysToRemove`).
5. **Remarks that look like formulas** (`=HYPERLINK(...)`) must land in Excel as plain text. Pinned in Task 4.

---

### Task 1: Schema, migrations and server test runner

**Files:**
- Modify: `apps/server/prisma/schema.prisma`
- Create: `apps/server/prisma/migrations/20261126000000_stage_enum_values/migration.sql`
- Create: `apps/server/prisma/migrations/20261126000100_element_stage_records/migration.sql`
- Modify: `apps/server/package.json` (add `"test": "tsx --test \"src/**/*.test.ts\""`, add `exceljs@4.4.0`)

**Interfaces:**
- Produces (Prisma): enums `ElementStatus { Casted Delivered Inspected Received Installed }` (`Delivered` commented `// legacy, never written`), `StageType { PRE_DELIVERY_INSPECTION DELIVERY_RECEIVING INSTALLATION }`, `InspectionResult { PASSED FAILED }`, `ReceivingResult { PASSED WITH_DAMAGE }`, `CardinalDirection { N E S W }`; `DocumentCategory` gains `INSPECTION_SHEET`, `DELIVERY_RECEIPT`.
- Produces (models), all ids `cuid()`, cascade from `Element`:
  - `StageRecord { id, elementId, projectId, stage StageType, date DateTime @db.Date, personName String?, documentId String? @unique -> Document (onDelete: SetNull), createdById, updatedById -> User, createdAt, updatedAt; @@unique([elementId, stage]) }`
  - `InspectionRow { id, stageRecordId (cascade), sortOrder Int, batch String, quantity Int, result InspectionResult, observedDamage String?, repairDate DateTime? @db.Date }`
  - `ReceivingRow { id, stageRecordId (cascade), sortOrder Int, batch String, quantity Int, result ReceivingResult, remarks String? }`
  - `InstallationRow { id, stageRecordId (cascade), sortOrder Int, batch String, catchBasinNumber String, direction CardinalDirection, isEndPart Boolean @default(false), remarks String? }`
  - `StagePhoto { id, s3Key @unique, mimeType, sizeBytes Int, name, createdAt, stageRecordId String? (cascade), inspectionRowId String? (cascade) }`
- Batch is a `String` (our call: client batch labels are unconfirmed text).

- [ ] **Step 1: Edit `schema.prisma`** with the enums and models above (add back-relations on `Element`, `User`, `Document`).
- [ ] **Step 2: Write migration 1** by hand: only `ALTER TYPE "ElementStatus" ADD VALUE 'Inspected'` / `'Received'` / `'Installed'` and `ALTER TYPE "DocumentCategory" ADD VALUE 'INSPECTION_SHEET'` / `'DELIVERY_RECEIPT'`.
- [ ] **Step 3: Generate migration 2** with `pnpm --filter @icp/server prisma:migrate -- --create-only --name element_stage_records`, rename the folder to the timestamp above, then append:
  ```sql
  ALTER TABLE "InspectionRow" ADD CONSTRAINT "InspectionRow_failed_needs_damage"
    CHECK ("result" <> 'FAILED' OR "observedDamage" IS NOT NULL);
  ALTER TABLE "StagePhoto" ADD CONSTRAINT "StagePhoto_one_parent"
    CHECK (num_nonnulls("stageRecordId", "inspectionRowId") = 1);
  ```
- [ ] **Step 4: Validate**
  Run: `node scripts/check-zero-downtime-migrations.mjs apps/server/prisma/migrations/20261126*/migration.sql`
  Expected: `Validated 2 migration file(s).`
- [ ] **Step 5: Apply locally**
  Run: `pnpm --filter @icp/server prisma:migrate`
  Expected: both migrations applied, client generated, no prompt to reset.
- [ ] **Step 6: Install exceljs and add test script**
  Run: `pnpm --filter @icp/server add exceljs@4.4.0` then `pnpm --filter @icp/server test`
  Expected: runner starts and reports 0 tests (no failure).
- [ ] **Step 7: Commit** `feat(db): add element stage record tables and statuses`

---

### Task 2: Stage rules and request schemas

**Files:**
- Create: `apps/server/src/modules/stages/rules.ts`
- Create: `apps/server/src/modules/stages/schemas.ts`
- Test: `apps/server/src/modules/stages/rules.test.ts`, `apps/server/src/modules/stages/schemas.test.ts`
- Modify: `packages/shared/src/index.ts` (types below)

**Interfaces:**
- Produces (shared): `ElementStatus = "Casted" | "Inspected" | "Received" | "Installed"`; `StageType`; `InspectionRowDTO`, `ReceivingRowDTO`, `InstallationRowDTO`, `StagePhotoDTO { id, name, mimeType, sizeBytes, url }`, `StageRecordDTO { stage, date, personName, document: ProjectDocumentDTO | null, photos, rows, updatedBy, updatedAt }`, `ElementStagesDTO { records: Partial<Record<StageType, StageRecordDTO>>; allowed: Record<StageType, { canSave: boolean; canDelete: boolean }> }`; request DTOs `SaveInspectionRequestDTO`, `SaveReceivingRequestDTO`, `SaveInstallationRequestDTO` matching the zod bodies; `formatInstallationLocation(catchBasinNumber: string, isEndPart: boolean): string`.
- Produces (rules.ts), where `status` may be the legacy `"Delivered"` (rank = Received):
  - `STAGE_ORDER: StageType[]`, `STAGE_STATUS: Record<StageType, ElementStatus>`
  - `canSaveStage(stage, status, existing: StageType[]): boolean`: true if the stage already exists, or it's the first stage, or the previous stage exists, or `rank(status) >= rank(STAGE_STATUS[previous])`
  - `statusAfterSave(stage, status): ElementStatus`: the higher of current and the stage's status
  - `canDeleteStage(stage, existing): boolean`: the stage exists and no later stage exists
  - `statusAfterDelete(stage): ElementStatus`: the previous stage's status, or `Casted`
  - `stageKeyPrefix(projectId, shortToken): string`: `withS3EnvironmentRoot(\`projects/${projectId}/elements/${shortToken}/stages/\`)`
  - `keysToRemove(before: string[], after: string[]): string[]`
- Produces (schemas.ts): `stageParamSchema`, `stageUploadUrlBodySchema` (`{ fileName, mimeType, sizeBytes, kind: "photo" | "pdf" }`), `inspectionBodySchema`, `receivingBodySchema`, `installationBodySchema`, `stageBodySchemas: Record<StageType, ZodTypeAny>`, `assertKeysUnderPrefix(keys: string[], prefix: string): void` (throws `HttpError(400, "Upload does not belong to this element.")`).
- Body rules: `date` matches `/^\d{4}-\d{2}-\d{2}$/`; `personName` trimmed 1–120 (required for inspection and receiving, absent for installation); `rows` 1–50; `batch` trimmed 1–30; `quantity` int 1–100000; `catchBasinNumber` trimmed 1–30; `remarks`/`observedDamage` ≤ 1000; photos ≤ 10 per group, `image/` mime; `pdf` nullable with `application/pdf` mime. A FAILED row requires `observedDamage`. A PASSED row has `observedDamage`, `repairDate` and `repairPhotos` stripped by a transform.

- [ ] **Step 1: Write failing tests in `rules.test.ts`**
  ```ts
  test("receiving needs inspection first", () => assert.equal(canSaveStage("DELIVERY_RECEIVING", "Casted", []), false));
  test("receiving allowed after inspection", () => assert.equal(canSaveStage("DELIVERY_RECEIVING", "Inspected", ["PRE_DELIVERY_INSPECTION"]), true));
  test("legacy Received element can install", () => assert.equal(canSaveStage("INSTALLATION", "Received", []), true));
  test("legacy Delivered treated as Received", () => assert.equal(canSaveStage("INSTALLATION", "Delivered", []), true));
  test("legacy element can backfill inspection", () => assert.equal(canSaveStage("PRE_DELIVERY_INSPECTION", "Received", []), true));
  test("editing inspection keeps Received", () => assert.equal(statusAfterSave("PRE_DELIVERY_INSPECTION", "Received"), "Received"));
  test("saving receiving moves to Received", () => assert.equal(statusAfterSave("DELIVERY_RECEIVING", "Inspected"), "Received"));
  test("only latest deletable", () => assert.equal(canDeleteStage("PRE_DELIVERY_INSPECTION", ["PRE_DELIVERY_INSPECTION", "DELIVERY_RECEIVING"]), false));
  test("delete installation → Received", () => assert.equal(statusAfterDelete("INSTALLATION"), "Received"));
  test("delete inspection → Casted", () => assert.equal(statusAfterDelete("PRE_DELIVERY_INSPECTION"), "Casted"));
  test("keysToRemove", () => assert.deepEqual(keysToRemove(["a", "b", "c"], ["b", "d"]), ["a", "c"]));
  ```
  And in `schemas.test.ts`:
  ```ts
  test("failed row needs damage", () => assert.equal(inspectionBodySchema.safeParse(body({ result: "FAILED" })).success, false));
  test("passed row strips repair fields", () => assert.deepEqual(parsedRow({ result: "PASSED", observedDamage: "x", repairPhotos: [photo()] }).repairPhotos, []));
  test("pdf must be pdf", () => assert.equal(inspectionBodySchema.safeParse(body({}, { pdf: { ...photo(), mimeType: "image/png" } })).success, false));
  test("11 photos rejected", () => /* photos: Array(11) */ ...false);
  test("foreign key rejected", () => assert.throws(() => assertKeysUnderPrefix(["dev/projects/OTHER/x.jpg"], "dev/projects/P1/elements/T1/stages/"), /does not belong/));
  test("location label", () => { assert.equal(formatInstallationLocation("CB-12", true), "CB-12E"); assert.equal(formatInstallationLocation("CB-12", false), "CB-12"); });
  ```
  (`body`, `parsedRow`, `photo` are small local fixture helpers in the test file.)
- [ ] **Step 2: Run and see them fail**
  Run: `pnpm --filter @icp/server test`
  Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** `rules.ts`, `schemas.ts` and the shared types and `formatInstallationLocation` per the Interfaces block.
- [ ] **Step 4: Run and see them pass**
  Run: `pnpm --filter @icp/server test`
  Expected: all PASS.
- [ ] **Step 5: Commit** `feat(stages): add stage rules and request validation`

---

### Task 3: Stage API routes

**Files:**
- Create: `apps/server/src/modules/stages/routes.ts`
- Modify: `apps/server/src/routes.ts` (mount `elementsStagesRouter` at `/elements`)
- Modify: `apps/server/src/modules/_shared/mappers.ts` (add `mapStageRecord`)
- Modify: `apps/server/src/modules/documents/routes.ts` (the element document list returns only `TEST_RESULT` and `PLAN`, so stage PDFs don't show up in the Documents section)

**Interfaces:**
- Consumes: everything Task 2 produces.
- Produces endpoints:
  - `GET /elements/:elementId/stages` → `ElementStagesDTO` (photo `url` = presigned download URL via `createPresignedDownloadUrl`)
  - `POST /elements/:elementId/stages/upload-url` → `UploadUrlResponseDTO`; key = `${stageKeyPrefix}${Date.now()}-${sanitizeName(fileName)}`
  - `PUT /elements/:elementId/stages/:stage` → `{ record: StageRecordDTO, status: ElementStatus }`
  - `DELETE /elements/:elementId/stages/:stage` → `{ status: ElementStatus }`

- [ ] **Step 1: Implement PUT** in one `prisma.$transaction`:
  - Load the element and existing stage types. Return 409 `"Record the previous stage first."` when `!canSaveStage`.
  - Run `assertKeysUnderPrefix` over every photo and PDF key.
  - Upsert the `StageRecord`, delete its old rows and record-level photos, then create the new rows and photos with `sortOrder` = array index.
  - Create or replace the PDF as a `Document` (`scope: ELEMENT`, category `INSPECTION_SHEET` or `DELIVERY_RECEIPT`, `docType: PDF`).
  - Set `element.status = statusAfterSave(...)`.
  - Write an `Activity` (`type: "status"`, action e.g. `"Pre-Delivery Inspection saved"`).
  - After the commit, `removeObject` each key from `keysToRemove(oldKeys, newKeys)`, logging failures without throwing.
- [ ] **Step 2: Implement DELETE.** Return 409 `"Only the latest stage can be deleted."` when `!canDeleteStage`. In a transaction, delete the record (cascade) and its `Document`, set `status = statusAfterDelete(stage)` and write an Activity. After the commit, remove all of its S3 keys.
- [ ] **Step 3: Implement GET and upload-url**, using the same guards as the element GET and the progress upload-url routes.
- [ ] **Step 4: Typecheck**
  Run: `pnpm build:server`
  Expected: exits 0.
- [ ] **Step 5: Smoke-test against local dev** (`pnpm dev`, admin token from dev login), using curl:
  - PUT inspection with one FAILED row → 200, status `Inspected`
  - PUT installation → 409
  - PUT a photo key from another element → 400
  - DELETE inspection → status `Casted`
- [ ] **Step 6: Commit** `feat(stages): add stage record API`

---

### Task 4: Summary Sheet builder and Excel export

**Files:**
- Create: `apps/server/src/modules/stages/summary.ts`, `apps/server/src/modules/stages/xlsx.ts`
- Test: `apps/server/src/modules/stages/summary.test.ts`
- Modify: `apps/server/src/modules/stages/routes.ts` (two GET routes)
- Modify: `packages/shared/src/index.ts` (`SummarySheetDTO`)

**Interfaces:**
- Produces: `SummarySheetDTO { title: string; header: [string, string][]; sections: { title: string; fields: [string, string][]; columns: string[]; rows: string[][]; emptyText: string | null }[] }`
- `buildSummarySheet(element: ElementRecord & { project: { name: string } }, records: StageRecordWithRows[], exportedAt: Date): SummarySheetDTO`
  - Header: Project, Element, Serial Number, Batch, Location, Casting Date, Status, Exported.
  - Sections, in spec order:
    - Inspection columns: `Batch, Qty, Result, Observed Damage, Repair Date`; fields: Date, Inspected By, Post-Fabrication Photos (count), RIN Attached (Yes/No).
    - Receiving columns: `Batch, Qty, Result, Remarks`; fields: Date, Received By, Delivery Photos (count), Receipt Attached.
    - Installation columns: `Batch, Location, Direction, Remarks`, where Location = `formatInstallationLocation`.
  - Results print as `Passed`, `Failed`, `With Damage`. A missing stage gives `emptyText: "Not yet recorded"`.
- `toXlsxBuffer(sheet: SummarySheetDTO): Promise<Buffer>`: one worksheet named `Summary`, bold section titles and column headers, column widths set. Every cell is written as a string value, never as a formula.
- Routes: `GET /elements/:elementId/stages/summary` → `SummarySheetDTO`; `GET /elements/:elementId/stages/summary.xlsx` → the file, with `Content-Disposition: attachment; filename="<serialNumber or name>-summary.xlsx"` (sanitized).

- [ ] **Step 1: Write failing tests**
  ```ts
  test("empty element shows not recorded", () => assert.deepEqual(buildSummarySheet(el(), [], now).sections.map(s => s.emptyText), ["Not yet recorded", "Not yet recorded", "Not yet recorded"]));
  test("failed row printed", () => assert.deepEqual(section(withInspection([{ result: "FAILED", observedDamage: "Chipped edge", repairDate: d("2026-11-20") }]), 0).rows[0], ["3", "10", "Failed", "Chipped edge", "2026-11-20"]));
  test("end part location", () => assert.equal(section(withInstallation([{ catchBasinNumber: "CB-12", isEndPart: true }]), 2).rows[0][1], "CB-12E"));
  test("formula text stays text", async () => {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await toXlsxBuffer(sheetWithRemark("=HYPERLINK(\"x\")")));
    const cell = findCell(wb, "=HYPERLINK(\"x\")"); assert.equal(cell.type, ExcelJS.ValueType.String);
  });
  ```
- [ ] **Step 2: Run and see them fail**
  Run: `pnpm --filter @icp/server test`
  Expected: FAIL.
- [ ] **Step 3: Implement** `summary.ts`, `xlsx.ts` and the two routes.
- [ ] **Step 4: Run and see them pass**
  Run: `pnpm --filter @icp/server test`
  Expected: PASS. Then open the downloaded file from the dev server in Excel or LibreOffice and check that it reads correctly.
- [ ] **Step 5: Commit** `feat(stages): add summary sheet preview and Excel export`

---

### Task 5: Status rollout across existing code

**Files:**
- Modify: `apps/server/src/modules/elements/schemas.ts` (remove `status` from the update body; create always sets `Casted`)
- Modify: `apps/server/src/modules/elements/routes.ts:46,110-116` (list filter accepts the four statuses; batch summary counts)
- Modify: `apps/server/src/modules/projects/routes.ts:94-131`, `apps/server/src/modules/_shared/mappers.ts:38-42,148-165` (summary counts; map a stored `Delivered` to `Received`)
- Modify: `packages/shared/src/index.ts` (`ProjectElementSummaryDTO` and `ProjectElementBatchSummaryDTO` become `{ total, casted, inspected, received, installed }`; remove `status` from `Create/UpdateElementRequestDTO`)
- Modify: `apps/web/src/app/lib/api/client.ts:263`, `apps/web/src/app/pages/ProjectDetail.tsx:68,100,968-995,1420-1426`, `apps/web/src/app/pages/ProjectBatchDetail.tsx:24,59,93,123,143-148,177-180`, `apps/web/src/app/pages/PrecastElementDetail.tsx:326,442,535,573,805-808,855,950-952,992-994`
- Create: `apps/web/src/app/lib/elementStatus.ts`: `ELEMENT_STATUSES`, and `STATUS_STYLE: Record<ElementStatus, { badge: string; bar: string }>` (Casted brand-secondary, Inspected amber, Received blue, Installed green). Every badge and bar listed above uses it.

**Interfaces:**
- Consumes: shared `ElementStatus` from Task 2.

- [ ] **Step 1: Server changes**, then run `pnpm build:server`. Expected: exits 0.
- [ ] **Step 2: Web changes.**
  - The create-element form drops its status select.
  - The element edit form drops its status select.
  - The batch page filter lists the four statuses.
  - Batch cards show a non-zero count per status, e.g. `2 inspected · 5 casted`, and keep the green accent when `installed === total`.
- [ ] **Step 3: Build**
  Run: `pnpm build:web`
  Expected: exits 0 with no type errors.
- [ ] **Step 4: Check in the browser.** Load a project page and a batch page; a migrated element shows `Received`, and filtering by each status works.
- [ ] **Step 5: Commit** `feat(elements): replace Delivered with stage-driven statuses`

---

### Task 6: Stage forms on the element page

**Files:**
- Modify: `apps/web/src/app/lib/api/client.ts` (`getElementStages`, `createStageUploadUrl`, `saveStage`, `deleteStage`, `getStageSummary`, `downloadStageSummary(elementId): Promise<Blob>`, the last via a small `requestBlob` that reuses the auth header and refresh logic of `request`)
- Create: `apps/web/src/app/components/stages/StagesSection.tsx` (tabs via `SlidingSectionTab`: the three stages plus Summary; loads `ElementStagesDTO`)
- Create: `apps/web/src/app/components/stages/InspectionForm.tsx`, `ReceivingForm.tsx`, `InstallationForm.tsx`
- Create: `apps/web/src/app/components/stages/UploadFields.tsx` (`PhotoField` and `PdfField`, using `uploadToPresignedUrl`, `getUploadErrorMessage`, `MAX_DOCUMENT_UPLOAD_SIZE_BYTES`)
- Modify: `apps/web/src/app/pages/PrecastElementDetail.tsx` (render `<StagesSection elementId canEdit onStatusChange />`; update the status badge from the save or delete response)

**Interfaces:**
- Consumes: the Task 3 endpoints and Task 2 request DTOs.
- Each form: props `{ elementId: string; record?: StageRecordDTO; canEdit: boolean; canDelete: boolean; onSaved(status: ElementStatus): void }`.

- [ ] **Step 1: Inspection form** matching the spec sketch:
  - Fields: date, Inspected By, post-fabrication photos, and rows with batch, qty and a Passed/Failed radio. Choosing Failed reveals Observed Damage, Repair Date and post-repair photos.
  - "+ Add batch" pre-fills the element's batch (our call); a row can be removed while more than one remains.
  - RIN PDF upload, then Save.
- [ ] **Step 2: Receiving form** (Passed / With Damage plus Remarks, Delivery Receipt PDF) and **Installation form** (catch basin, an N/E/S/W select, an "End part" checkbox, a live label preview using `formatInstallationLocation`, remarks).
- [ ] **Step 3: Access rules.**
  - A stage tab with `canSave: false` is disabled, with the note `Record <previous stage> first.`
  - `canEdit` false (client role) shows read-only values and no inputs.
  - Server error messages show in the existing toaster.
- [ ] **Step 4: Build and check.**
  Run: `pnpm build:web`. Expected: exits 0.
  In the browser as admin:
  - Save each stage in order; the badge moves Casted → Inspected → Received → Installed.
  - Switch a FAILED row to PASSED and save; its repair photos are gone after reload.
  - Delete Installation; the badge shows Received.
  - As a client account, the forms are read-only.
  - Use phone width (375px) to check the rows stack without horizontal scroll.
- [ ] **Step 5: Commit** `feat(web): add stage record forms to element page`

---

### Task 7: Summary tab

**Files:**
- Create: `apps/web/src/app/components/stages/SummaryPreview.tsx`
- Modify: `apps/web/src/app/components/stages/StagesSection.tsx` (Summary tab)

**Interfaces:**
- Consumes: `getStageSummary`, `downloadStageSummary` (Task 6), `SummarySheetDTO` (Task 4).

- [ ] **Step 1: Render `SummarySheetDTO` generically:**
  - The header as a label/value grid.
  - Each section with its title, fields, then a table (scrolls horizontally inside its own box on mobile) or the `emptyText`.
  - A "Download Excel" button saves the blob as `<serialNumber or name>-summary.xlsx`. The preview refetches whenever the tab opens after a save.
- [ ] **Step 2: Build and check.**
  Run: `pnpm build:web`. Expected: exits 0.
  In the browser:
  - The preview matches the downloaded file row for row.
  - The download works as a client account.
- [ ] **Step 3: Commit** `feat(web): add element summary sheet preview and download`

---

### Task 8: Final verification

- [ ] Run `pnpm --filter @icp/server test && pnpm build && pnpm test:migrations` and `node scripts/check-zero-downtime-migrations.mjs apps/server/prisma/migrations/20261126*/migration.sql`. Expected: all pass.
- [ ] Walk the full flow once more on a fresh element and on a migrated `Received` element (Review Focus 3).
- [ ] Note for the deploy: migrations run while the old server still serves, and the old Prisma client throws on an unknown `Received` value. So this release does NOT update existing `Delivered` rows; the new code treats `Delivered` as `Received` everywhere. The data `UPDATE "Element" SET "status" = 'Received' WHERE "status" = 'Delivered'` ships as a separate migration in a later release.
