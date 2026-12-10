# Element Stage Records Design

**Date:** 2026-11-23
**Status:** Approved

## Intent

After an element is cast, the client wants to record three more stages on the precast element page: **Pre-Delivery Inspection**, **Delivery Receiving** and **Installation**. Each stage has its own form, photos and (for the first two) a PDF. All three are collected into a **Summary Sheet** for that element, which can be previewed and exported to Excel.

**Working assumption (not confirmed by the client):** records are made **one element at a time**, on that element's page. "Batch" and "quantity" in the assessment lists are rows within that one element's record. If the client actually records one inspection for many elements at once (e.g. a whole truckload), the forms would move to project or batch level. That would be a different scope and needs a new quote.

## Goals

- Capture the three stages exactly as the client listed them (fields below).
- Move the element's status forward as stages are recorded.
- Provide a per-element Summary Sheet with an on-screen preview and an Excel (.xlsx) download.
- Have the database itself enforce data integrity, because these are quality and delivery records the client may need to rely on.

## Non-goals

- No project-wide or batch-wide summary sheet. The Summary Sheet is per element only.
- No bulk entry across multiple elements.
- No re-inspection history: one record per stage per element.
- No approval or sign-off workflow, e-signatures or notifications.
- No PDF export of the Summary Sheet (Excel only).
- No client-provided Excel template. We design our own format.

## Anti-goals

- The Summary Sheet must never disagree with what the stage forms show. Both read from the same records.
- Clients (the `client` role) must not be able to create or change stage records.

## Current state

- `Element.status` is an enum with `Casted` and `Delivered` (`apps/server/prisma/schema.prisma`).
- The batch summaries (`elements/routes.ts`), the batch page filter (`ProjectBatchDetail.tsx`) and the element page badge and dropdown (`PrecastElementDetail.tsx`) all use those two values.
- Photo uploads already use presigned S3 URLs (`progress/routes.ts`, `uploadToPresignedUrl`). PDF uploads already exist for element documents (25 MB limit).
- Writes are restricted to `admin` and `editor` via `roleGuard`.
- The project has no Excel export yet.

## Stages and fields

### 1. Pre-Delivery Inspection
- Inspection Date (required)
- Inspected By (required, free text)
- Post-Fabrication photos (one or more)
- Assessment rows (at least one, with "Add batch"):
  - Batch number, Quantity, Result: **PASSED** or **FAILED**
  - If FAILED: Observed Damage (required), Repair Date, Post-Repair photos
- Attachment of RIN/Inspection Sheet (PDF)

### 2. Delivery Receiving
- Delivery Date (required)
- Received By (required, free text)
- Delivery documentation photos (one or more)
- Assessment rows (at least one, with "Add batch"):
  - Batch number, Quantity, Result: **PASSED** or **WITH DAMAGE**, Remarks
- Attachment of Delivery Receipt (PDF)

### 3. Installation
- Installation Date (required)
- Installation Location rows (at least one, with "Add batch"):
  - Batch number, Catch Basin Number, Cardinal Direction (N / E / S / W), End part (checkbox), Remarks
  - The displayed location is the catch basin number with "E" appended when it is an end part (e.g. `CB-12E`). The "E" is derived from the checkbox, not typed in.

## Approaches considered

1. **Separate tables for every stage** (a record table and a rows table per stage). Strictest, but triples the shared logic (date, person, PDF, photos).
2. **One shared record table and one shared rows table**, with stage-specific columns left empty where a stage doesn't use them. Least code, but the database can't enforce per-stage rules, and the rows table gets messier with every client change.
3. **Free-form data stored in one column.** Fastest, but no integrity checks, and the export has to dig values out by hand.

**Chosen: a hybrid of 1 and 2.** One shared stage-record table and one shared photo table, plus a separate rows table for each stage. The parts common to all stages are written once. The parts that differ are strict, and the database enforces them. A future stage means one new rows table. Estimated at about 20–30% more server work than approach 2, with the same frontend effort.

## Data model

```
enum ElementStatus { Casted, Inspected, Received, Installed }   // replaces Delivered
enum StageType     { PRE_DELIVERY_INSPECTION, DELIVERY_RECEIVING, INSTALLATION }
enum InspectionResult { PASSED, FAILED }
enum ReceivingResult  { PASSED, WITH_DAMAGE }
enum CardinalDirection { N, E, S, W }

StageRecord
  id, elementId, projectId, stage: StageType
  date, personName (Inspected By / Received By; null for Installation)
  documentId? -> Document (the RIN sheet or Delivery Receipt PDF)
  createdById, updatedById, createdAt, updatedAt
  @@unique([elementId, stage])            // one per stage per element

InspectionRow   (stageRecordId, batch, quantity, result, observedDamage?, repairDate?, sortOrder)
  DB check: result = FAILED  ->  observedDamage is not null
ReceivingRow    (stageRecordId, batch, quantity, result, remarks?, sortOrder)
InstallationRow (stageRecordId, batch, catchBasinNumber, direction, isEndPart, remarks?, sortOrder)

StagePhoto
  id, s3Key, mimeType, sizeBytes, name, createdAt
  stageRecordId?            // post-fabrication / delivery documentation photos
  inspectionRowId?          // post-repair photos
  DB check: exactly one of the two is set
```

- Deleting an element cascades to its stage records, rows and photos.
- The PDFs reuse the existing `Document` model with two new `DocumentCategory` values (`INSPECTION_SHEET`, `DELIVERY_RECEIPT`), so the existing viewer and download work unchanged.
- The per-stage CHECK constraints are added as raw SQL in the migration, because Prisma can't declare them.

## Status flow

`Casted → Inspected → Received → Installed`

- Saving a stage record sets the element's status to that stage's status.
- A stage can only be created once the previous stage exists (Receiving needs an Inspection, Installation needs a Receiving). *(Our call: prevents gaps in the Summary Sheet.)*
- A FAILED inspection row does not block the next stage, because the repair is recorded on the same row. *(Our call.)*
- The manual status dropdown on the element page is removed. Status is driven by the stages. *(Our call: avoids the status and the records disagreeing.)*
- Deleting the latest stage record moves the status back one step. Only the latest stage can be deleted.

**Migration:** existing `Delivered` elements are treated as `Received` (no stage records) by the code. Rewriting the stored values ships as a separate data migration in a later release, because the old server's Prisma client would throw on `Received` while migrations run during deploy. Batch summaries, the batch page filter, the element badge and the activity log are updated for the four statuses. Batch cards show counts per status instead of "delivered · casted".

## Permissions

- `admin` and `editor` can create, edit and delete stage records and upload their files (same `roleGuard` as the element edit route).
- `client` can view the stage sections and the Summary Sheet and download the Excel file.
- Each save writes an `Activity` entry (type `status`) so the existing timeline shows it.

## API (outline)

Under `/projects/:projectId/elements/:elementId`:
- `GET  /stages`: all three records with rows, photos and PDF.
- `PUT  /stages/:stage`: create or replace that stage's record and rows in one transaction (validated with a zod schema per stage).
- `DELETE /stages/:stage`: latest stage only.
- `POST /stages/photos/upload-url`: presigned upload, same pattern as progress images.
- `GET  /stages/summary.xlsx`: Excel export.

## Element page UI

A new "Stages" section on `PrecastElementDetail.tsx` with three tabs (reusing `SlidingSectionTab`), one per stage, plus a "Summary Sheet" tab:

```
[ Pre-Delivery Inspection ] [ Delivery Receiving ] [ Installation ] [ Summary ]

Inspection Date [____]   Inspected By [__________]
Post-Fabrication Photos  [+ Upload]  ▢ ▢ ▢

Assessment
 Batch | Qty | Result          |
 3     | 10  | (•) Passed ( ) Failed
 4     | 6   | ( ) Passed (•) Failed  → Observed Damage [____] Repair Date [__] Post-Repair Photos [+]
 [+ Add batch]

RIN / Inspection Sheet (PDF)  [Upload]
                                                  [Save]
```

- A tab for a stage that isn't available yet is shown disabled, with a note saying which stage comes first.
- Clients see the same layout as read-only.

## Summary Sheet

**Preview** (Summary tab) and **Excel** contain the same content:

1. Header: project name, element name, serial number, batch, location, casting date, current status, export date.
2. Pre-Delivery Inspection: date, inspected by, then a table of Batch / Qty / Result / Observed Damage / Repair Date. Photos are listed by count, plus "RIN attached: yes/no".
3. Delivery Receiving: date, received by, then a table of Batch / Qty / Result / Remarks, plus "Receipt attached: yes/no".
4. Installation: date, then a table of Batch / Location (e.g. `CB-12E`) / Direction / Remarks.

- A stage with no record shows "Not yet recorded".
- Generated on the server with **exceljs** (new dependency, our call) so the file matches the preview exactly. Photos are not embedded in the Excel file. *(Our call: keeps the file small. Can be added later if the client wants them.)*

## Left to the builder

- Exact styling of the tabs and the Excel formatting (column widths, bold headers, freeze panes).
- Whether "Add batch" pre-fills the element's own batch number.
- Photo limits per upload (follow the existing progress-image limits).

## Open with the client (affects the quote)

1. Confirm the one-element-at-a-time assumption.
2. Confirm that existing "Delivered" elements can become "Received".
3. Confirm that stages must be done in order.
