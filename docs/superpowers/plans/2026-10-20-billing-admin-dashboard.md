# Billing & Admin Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a public billing site (`billing.icpfnetengineering.com`), a superadmin dashboard (`admin.icpfnetengineering.com`), and an nginx-enforced kill switch for `icpfnetengineering.com`, all on the existing droplet/monorepo, with manual (non-gateway) payment confirmation.

**Architecture:** Two new Vite+React apps (`apps/billing`, `apps/admin`) alongside the existing `apps/web`, each with its own `dist/`, each served by its own nginx `server {}` block under the existing wildcard cert. One new Express module (`billing`) added to the existing `@icp/server`, exposing public read endpoints (consumed by `apps/billing`) and superadmin-gated write endpoints (consumed by `apps/admin`), backed by new Prisma models. A new, separate superadmin credential (env-seeded, own JWT claim) gates `apps/admin` and the write endpoints — it is not the existing `admin` `User` role. The kill switch is a flag file under `/opt/icp-website/shared/`, toggled by the server, checked by nginx on every request to the main site before proxying anywhere.

**Tech Stack:** Existing stack only — Express 4, Prisma 6 + PostgreSQL, Zod, JWT (`jsonwebtoken`), `bcryptjs`, Nodemailer, `express-rate-limit`, Vite + React + Tailwind, `@aws-sdk/client-s3` (already DigitalOcean Spaces-compatible). New dependency: a Node PDF library for invoice export (`pdf-lib`, no native bindings, works in this stack) and a DigitalOcean API client (plain `fetch` against the documented REST API — no official DO Node SDK needed for the two endpoints used).

**Spec:** `docs/superpowers/specs/2026-10-20-billing-admin-design.md`

## Global Constraints

- No payment gateway integration anywhere in this feature.
- No client login system; the billing site is unauthenticated and read-only from the client's perspective.
- Superadmin credential is seeded from env vars (`SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD_HASH` or equivalent) and is **not** a `User` row with the existing `admin` role — existing `admin`-role users get zero access to billing, payment methods, or the kill switch.
- DigitalOcean API token and all other new secrets are env vars only, validated through the existing `envSchema` pattern in `apps/server/src/config/env.ts`.
- Kill-switch flag file must live under `/opt/icp-website/shared/` (survives release swaps), never under `releases/<n>/`.
- Monthly invoice generation must be idempotent at the DB level (unique constraint on year+month) and must not double-fire across the 2 PM2 cluster workers already running in production.
- Live DO stats endpoint must be server-cached (~30-60s) and rate-limited; the DO API token is never sent to the browser.
- Frontend split: three separate Vite apps (`apps/web`, `apps/billing`, `apps/admin`), each its own `dist`, matching the user's explicit choice.

## Review Focus

- **Invoice total overflow/precision:** amounts are money — Prisma `Int` (smallest currency unit, e.g. centavos) must be used, not `Float`, or the cumulative "Pay Now" sum will drift. Test: generating several invoices and summing unpaid ones returns an exact integer total.
- **Subscription amount change mid-cycle:** editing the subscription amount must not retroactively change already-generated invoices. Test: change amount, assert prior invoices keep their original amount and only the next generated invoice uses the new one.
- **Kill switch surviving a deploy:** the flag file's location must not be wiped by the atomic release swap described in `deploy/README.md`. Test/verification: simulate a release swap (new symlink target) and assert the flag file (written to `shared/`) is still present and still honored by nginx config pointed at a stable path.
- **Double invoice generation across PM2 workers:** two workers racing to generate the same month's invoice. Test: concurrent calls to the generation function for the same month result in exactly one invoice row (DB unique constraint enforced, second call handled gracefully, not a 500).
- **Superadmin auth bleeding into/from existing admin auth:** a request authenticated with the existing site's `admin`-role JWT must be rejected by superadmin-gated endpoints, and vice versa. Test: existing admin JWT sent to a billing write endpoint returns 401/403; superadmin JWT sent to existing site admin endpoints is not accepted there either (separate secret/claim).

---

## File Structure

**New server module** (`apps/server/src/modules/billing/`):
- `schemas.ts` — Zod schemas for payment methods, subscription amount, invoice mark-paid, DO stats response shape.
- `superadminAuth.ts` — login/verify logic for the env-seeded superadmin credential (separate JWT secret/claim from the main auth module).
- `superadminGuard.ts` — Express middleware gating write routes, analogous to `middleware/authGuard.ts` but checking the superadmin claim.
- `invoiceGeneration.ts` — pure functions: compute next billing period, build invoice row, idempotent upsert.
- `killSwitch.ts` — read/write the maintenance flag file under `shared/`.
- `doStats.ts` — DigitalOcean API client + in-memory cache for droplet/Spaces stats.
- `pdf.ts` — render an invoice to a PDF buffer.
- `routes.ts` — mounts public routes (billing overview, invoices, payment methods list, DO stats) and superadmin routes (CRUD payment methods, subscription amount, mark-paid, invoice PDF, kill switch toggle, audit log list).
- `cron.ts` — monthly invoice generation scheduling, gated to a single PM2 worker.

**Prisma schema** (`apps/server/prisma/schema.prisma`): add `Invoice`, `PaymentMethod`, `SubscriptionConfig`, `BillingAuditLogEntry` models (see Task 1).

**New env vars** (`apps/server/src/config/env.ts`): `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD_HASH`, `SUPERADMIN_JWT_SECRET`, `DO_API_TOKEN`, `DO_DROPLET_ID`, `DO_SPACES_BUCKET_REGION_SLUG` (or equivalent identifiers DO's API needs), `MAINTENANCE_FLAG_PATH`.

**New seed script** (`apps/server/src/scripts/seedSuperadmin.ts`): mirrors `seedAdmin.ts` pattern, but writes to env-resolved config rather than a `User` row (see Task 2 for exact shape decision).

**New frontend apps:**
- `apps/billing/` — Vite+React, pages: Overview, Invoices (list + detail), Payment Methods (read-only display), Subscriptions (DO stats).
- `apps/admin/` — Vite+React, pages: Login, Overview, Payment Methods (CRUD), Subscription (edit amount), Invoices (list + mark paid + PDF export), Audit Log, Site Access (kill switch toggle).

**Nginx** (`deploy/nginx/`): add `billing.icpfnetengineering.com.conf` and `admin.icpfnetengineering.com.conf`; modify `icp-website.conf` to add the maintenance-flag check in front of all `location` blocks.

**Deploy** (`deploy/README.md`): document the two new release dirs/dist roots and the `shared/` flag file path — update as part of Task 9.

---

### Task 1: Prisma schema — billing models

**Files:**
- Modify: `apps/server/prisma/schema.prisma`
- Create: a new Prisma migration (via `prisma migrate dev`)

**Interfaces:**
- Produces: `Invoice { id, year, month, amountCents, status (enum: Unpaid/Paid), paidAt, createdAt }` with `@@unique([year, month])`; `PaymentMethod { id, type (enum: Bank/QRPh/Ewallet), label, details (String, free-form display text), imageUrl (String?, for a QRPh QR code image or similar), sortOrder, createdAt, updatedAt }`; `SubscriptionConfig { id, amountCents, effectiveFrom (DateTime), createdAt }` (append-only history, "current" = latest row); `BillingAuditLogEntry { id, action (String), details (String), occurredAt @default(now()) }`.

- [ ] **Step 1: Add the four models and enums to `schema.prisma`**

Use `Int` (cents/centavos) for all money fields per Global Constraints. `Invoice.status` as a new `InvoiceStatus` enum (`Unpaid`, `Paid`). `PaymentMethod.type` as a new `PaymentMethodType` enum (`Bank`, `QRPh`, `Ewallet`). Add `@@unique([year, month])` on `Invoice`.

- [ ] **Step 2: Generate and apply the migration**

Run: `pnpm --filter @icp/server run prisma:migrate` (will prompt a migration name, e.g. `add_billing_models`)
Expected: migration file created under `apps/server/prisma/migrations/`, applies cleanly to local dev DB.

- [ ] **Step 3: Run the existing zero-downtime migration check**

Run: `pnpm run test:migrations`
Expected: PASS (new migration is purely additive — new tables, no destructive ops).

- [ ] **Step 4: Commit**

```bash
git add apps/server/prisma/schema.prisma apps/server/prisma/migrations
git commit -m "feat(server): add billing Prisma models"
```

---

### Task 2: Superadmin credential + env config

**Files:**
- Modify: `apps/server/src/config/env.ts`
- Create: `apps/server/src/modules/billing/superadminAuth.ts`
- Create: `apps/server/src/scripts/seedSuperadmin.ts` (optional helper — see Step 3 note)
- Test: `apps/server/src/modules/billing/superadminAuth.test.ts`

**Interfaces:**
- Consumes: `env` from `config/env.js`; `hashPassword`/`verifyPassword` from `lib/password.js` (existing).
- Produces: `signSuperadminToken(): string`; `verifySuperadminToken(token: string): { role: "superadmin" }` (throws on invalid/expired); `verifySuperadminCredentials(email: string, password: string): boolean`.

- [ ] **Step 1: Add env vars to `envSchema`**

Add `SUPERADMIN_EMAIL: z.string().email()`, `SUPERADMIN_PASSWORD_HASH: z.string().min(1)`, `SUPERADMIN_JWT_SECRET: z.string().min(1)` to the schema in `apps/server/src/config/env.ts` (all required, no default — this feature doesn't run without them).

- [ ] **Step 2: Write the failing test for credential verification**

```ts
import test from "node:test";
import assert from "node:assert/strict";
import { verifySuperadminCredentials } from "./superadminAuth.js";

test("verifySuperadminCredentials rejects wrong password", async () => {
  const ok = await verifySuperadminCredentials("wrong@example.com", "wrong");
  assert.equal(ok, false);
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `node --test apps/server/src/modules/billing/superadminAuth.test.ts` (via `tsx` loader — match whatever invocation `test:migrations` uses at the root, adapted for TS; if the server package has no test script yet, add one: `"test": "node --import tsx --test src/**/*.test.ts"` to `apps/server/package.json`)
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `superadminAuth.ts`**

`verifySuperadminCredentials(email, password)`: lowercase-compare `email` against `env.SUPERADMIN_EMAIL`, then `verifyPassword(password, env.SUPERADMIN_PASSWORD_HASH)` (reuse existing `lib/password.js`); return boolean. `signSuperadminToken()`: `jsonwebtoken.sign({ role: "superadmin" }, env.SUPERADMIN_JWT_SECRET, { expiresIn: "12h" })`. `verifySuperadminToken(token)`: `jsonwebtoken.verify` with the same secret, assert payload `role === "superadmin"`, throw otherwise.

- [ ] **Step 5: Run test to verify it passes**

Run: same command as Step 3.
Expected: PASS.

- [ ] **Step 6: Document superadmin password hash generation**

`SUPERADMIN_PASSWORD_HASH` is produced once via the existing `hashPassword` function (e.g. a one-line script invocation, not a full seed script — simpler than `seedAdmin.ts` since there's no DB row to upsert). Add a short note to `apps/server/README.md` (or wherever env setup is documented) on how to generate it. Skip creating `seedSuperadmin.ts` as a separate script — unnecessary indirection for a single hash computation.

- [ ] **Step 7: Commit**

```bash
git add apps/server/src/config/env.ts apps/server/src/modules/billing/superadminAuth.ts apps/server/src/modules/billing/superadminAuth.test.ts apps/server/package.json
git commit -m "feat(server): add superadmin credential verification"
```

---

### Task 3: Superadmin auth routes + guard middleware

**Files:**
- Create: `apps/server/src/modules/billing/superadminGuard.ts`
- Modify: `apps/server/src/modules/billing/routes.ts` (create if not present yet — login route lives here)
- Modify: `apps/server/src/routes.ts` (mount `billingRouter`)
- Test: `apps/server/src/modules/billing/superadminGuard.test.ts`

**Interfaces:**
- Consumes: `verifySuperadminCredentials`, `signSuperadminToken`, `verifySuperadminToken` from Task 2.
- Produces: Express middleware `superadminGuard(req, res, next)` (mirrors `middleware/authGuard.ts` shape, rejects with 401 if missing/invalid bearer token or wrong role claim); route `POST /api/billing/admin/login` returning `{ token }`.

- [ ] **Step 1: Write the failing test for the guard**

```ts
import test from "node:test";
import assert from "node:assert/strict";
import { superadminGuard } from "./superadminGuard.js";

test("superadminGuard rejects missing bearer token", () => {
  const req: any = { headers: {} };
  const res: any = { status(code: number) { this.code = code; return this; }, json(body: any) { this.body = body; return this; } };
  superadminGuard(req, res, () => { throw new Error("next should not be called"); });
  assert.equal(res.code, 401);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @icp/server test` (assuming Task 2 added the test script)
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `superadminGuard.ts`**

Mirror the structure of `apps/server/src/middleware/authGuard.ts`: read `Authorization: Bearer <token>` header, 401 if missing; `verifySuperadminToken(token)` in try/catch, 401 on throw; on success attach `req.superadmin = true` and call `next()`.

- [ ] **Step 4: Run test to verify it passes**

Run: same as Step 2.
Expected: PASS.

- [ ] **Step 5: Implement `POST /api/billing/admin/login` in `routes.ts`**

Body validated via Zod (`{ email: string, password: string }`). Calls `verifySuperadminCredentials`; on success returns `{ token: signSuperadminToken() }`; on failure returns 401 with a generic message (don't leak which field was wrong). Apply `express-rate-limit` to this route using the same pattern as `forgotPasswordLimiter` in `modules/auth/routes.ts` (e.g. 10 attempts / 15 min).

- [ ] **Step 6: Mount the router**

In `apps/server/src/routes.ts`, import `billingRouter` from `./modules/billing/routes.js` and add `apiRouter.use("/billing", billingRouter);`.

- [ ] **Step 7: Commit**

```bash
git add apps/server/src/modules/billing/superadminGuard.ts apps/server/src/modules/billing/superadminGuard.test.ts apps/server/src/modules/billing/routes.ts apps/server/src/routes.ts
git commit -m "feat(server): add superadmin login route and guard middleware"
```

---

### Task 4: Invoice generation logic + payment methods + subscription CRUD

**Files:**
- Create: `apps/server/src/modules/billing/invoiceGeneration.ts`
- Create: `apps/server/src/modules/billing/schemas.ts`
- Modify: `apps/server/src/modules/billing/routes.ts`
- Test: `apps/server/src/modules/billing/invoiceGeneration.test.ts`

**Interfaces:**
- Consumes: `prisma` from `lib/prisma.js`; `InvoiceStatus`, `PaymentMethodType` enums from Prisma client (Task 1).
- Produces: `getCurrentSubscriptionAmountCents(): Promise<number>`; `generateInvoiceForMonth(year: number, month: number): Promise<Invoice>` (idempotent — relies on the `@@unique([year, month])` constraint, catches the unique-violation and returns the existing row instead of throwing); `backfillInvoicesSinceMarch2026(): Promise<Invoice[]>` (loops March 2026 → current month, calls `generateInvoiceForMonth` for each); `getOutstandingBalanceCents(): Promise<number>` (sum of `amountCents` where `status = Unpaid`).
- Routes produced (all under `/api/billing`): `GET /overview` (public: outstanding balance, next billing date, payment methods list), `GET /invoices` (public: list with status), `POST /admin/invoices/:id/mark-paid` (superadmin), `GET /admin/payment-methods` / `POST` / `PATCH /:id` / `DELETE /:id` (superadmin), `PUT /admin/subscription` (superadmin, body `{ amountCents }` — inserts a new `SubscriptionConfig` row effective next cycle, does not touch existing invoices), `POST /admin/payment-methods/upload-url` (superadmin, body `{ fileName: string, mimeType: string }`, returns `{ uploadUrl: string, publicUrl: string }` — reuses `createPresignedUploadUrl`/`createPublicObjectUrl` from the existing `lib/s3.ts`, same pattern as the existing project/element upload flow).

- [ ] **Step 1: Write the failing test for idempotent generation**

```ts
import test from "node:test";
import assert from "node:assert/strict";
import { generateInvoiceForMonth } from "./invoiceGeneration.js";

test("generateInvoiceForMonth is idempotent for concurrent calls", async () => {
  const [a, b] = await Promise.all([
    generateInvoiceForMonth(2026, 3),
    generateInvoiceForMonth(2026, 3),
  ]);
  assert.equal(a.id, b.id);
});
```

(Requires a test DB — follow whatever local Postgres setup `prisma:migrate dev` already assumes; if none exists yet, note this is the first server test needing a live DB and point it at `DATABASE_URL` from `.env`.)

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @icp/server test`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `invoiceGeneration.ts`**

`getCurrentSubscriptionAmountCents()`: `prisma.subscriptionConfig.findFirst({ orderBy: { effectiveFrom: "desc" } })`, throw if none seeded. `generateInvoiceForMonth(year, month)`: read current amount, `prisma.invoice.create({ data: { year, month, amountCents, status: "Unpaid" } })` wrapped in try/catch for the unique constraint (Prisma error code `P2002`) — on conflict, `findUnique` and return the existing row. `getOutstandingBalanceCents()`: `prisma.invoice.aggregate({ _sum: { amountCents: true }, where: { status: "Unpaid" } })`.

- [ ] **Step 4: Run test to verify it passes**

Run: same as Step 2.
Expected: PASS.

- [ ] **Step 5: Implement `schemas.ts`**

Zod schemas: `markPaidParamsSchema` (invoice id), `createPaymentMethodBodySchema` (`type`, `label`, `details`, optional `imageUrl`, optional `sortOrder`), `updatePaymentMethodBodySchema` (partial of create), `updateSubscriptionBodySchema` (`amountCents: z.number().int().positive()`), `uploadUrlBodySchema` (`fileName: z.string().min(1)`, `mimeType: z.string().min(1)`).

- [ ] **Step 6: Implement the routes in `routes.ts`**

`GET /overview` and `GET /invoices`: no guard (public). All `/admin/*` routes: `superadminGuard` applied. Use `validate` middleware (existing `middleware/validate.js`) with the schemas from Step 5. `mark-paid` route sets `status: "Paid"`, `paidAt: new Date()`, and writes a `BillingAuditLogEntry` row (`action: "invoice.marked_paid"`, `details: `Invoice ${year}-${month}``). `POST /admin/payment-methods/upload-url` calls `createPresignedUploadUrl({ key: ..., mimeType, acl: "public-read" })` from the existing `lib/s3.ts` (same module `apps/web`'s upload flow already uses) and returns both the presigned PUT URL and the resulting public URL (`createPublicObjectUrl`); the admin frontend then PUTs the file directly to Spaces and saves the public URL as `PaymentMethod.imageUrl`.

- [ ] **Step 7: Manual verification**

Run: `pnpm --filter @icp/server run dev`, then `curl -X POST localhost:4000/api/billing/admin/login -d '{"email":"...","password":"..."}' -H 'Content-Type: application/json'`, then use the returned token to `curl -X PUT localhost:4000/api/billing/admin/subscription -d '{"amountCents": 500000}' -H "Authorization: Bearer <token>" -H 'Content-Type: application/json'`.
Expected: 200 responses, new `SubscriptionConfig` row in DB, existing invoices unchanged.

- [ ] **Step 8: Commit**

```bash
git add apps/server/src/modules/billing/
git commit -m "feat(server): add invoice generation, payment methods, and subscription CRUD"
```

---

### Task 5: Monthly cron + March 2026 backfill, gated to one PM2 worker

**Files:**
- Create: `apps/server/src/modules/billing/cron.ts`
- Modify: `apps/server/src/index.ts` (wire up cron start)
- Test: `apps/server/src/modules/billing/cron.test.ts`

**Interfaces:**
- Consumes: `generateInvoiceForMonth`, `backfillInvoicesSinceMarch2026` from Task 4.
- Produces: `shouldRunOnThisWorker(): boolean` (true iff `process.env.NODE_APP_INSTANCE === "0"` or `pm2_id === "0"` — exact PM2 env var confirmed against `ecosystem.config.cjs`; falls back to `true` when not running under PM2, e.g. local dev); `startBillingCron(): void` (schedules `generateInvoiceForMonth` to run on the 1st of each month, only if `shouldRunOnThisWorker()`).

- [ ] **Step 1: Check which env var PM2 cluster mode sets for instance index**

Run: `cat /home/phaeton/Projects/icp-website/ecosystem.config.cjs` and confirm `exec_mode: "cluster"` / `instances` config; PM2 sets `NODE_APP_INSTANCE` in cluster mode — confirm this is the var to check (not `pm_id`, which is per-process-manager-wide, not per-instance-of-this-app).

- [ ] **Step 2: Write the failing test**

```ts
import test from "node:test";
import assert from "node:assert/strict";
import { shouldRunOnThisWorker } from "./cron.js";

test("shouldRunOnThisWorker is true when NODE_APP_INSTANCE is 0", () => {
  process.env.NODE_APP_INSTANCE = "0";
  assert.equal(shouldRunOnThisWorker(), true);
});

test("shouldRunOnThisWorker is false when NODE_APP_INSTANCE is 1", () => {
  process.env.NODE_APP_INSTANCE = "1";
  assert.equal(shouldRunOnThisWorker(), false);
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm --filter @icp/server test`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `cron.ts`**

No new dependency needed for a once-a-month check — avoid pulling in `node-cron` for something this infrequent; instead use a `setInterval` that checks "is today the 1st and have we already generated this month's invoice" every hour (idempotent generation from Task 4 makes this safe even if it fires more than once). `startBillingCron()` guards the whole thing behind `shouldRunOnThisWorker()`.

- [ ] **Step 5: Run test to verify it passes**

Run: same as Step 3.
Expected: PASS.

- [ ] **Step 6: Wire up in `index.ts` and run the one-time backfill on boot**

In `apps/server/src/index.ts`, after server start: `if (shouldRunOnThisWorker()) { await backfillInvoicesSinceMarch2026(); startBillingCron(); }`. Backfill is itself idempotent (Task 4), so safe to call on every boot of the designated worker.

- [ ] **Step 7: Commit**

```bash
git add apps/server/src/modules/billing/cron.ts apps/server/src/index.ts apps/server/src/modules/billing/cron.test.ts
git commit -m "feat(server): add monthly invoice cron gated to single PM2 worker"
```

---

### Task 6: Kill switch (server-side toggle + nginx enforcement)

**Files:**
- Create: `apps/server/src/modules/billing/killSwitch.ts`
- Modify: `apps/server/src/modules/billing/routes.ts`
- Modify: `apps/server/src/config/env.ts` (add `MAINTENANCE_FLAG_PATH`)
- Modify: `deploy/nginx/icp-website.conf`
- Create: `deploy/nginx/maintenance.html` (static suspended-access page)
- Test: `apps/server/src/modules/billing/killSwitch.test.ts`

**Interfaces:**
- Consumes: `env.MAINTENANCE_FLAG_PATH`; `superadminGuard` from Task 3.
- Produces: `isMaintenanceModeOn(): Promise<boolean>`; `setMaintenanceMode(on: boolean): Promise<void>` (writes/removes the flag file); routes `GET /api/billing/admin/site-access` and `POST /api/billing/admin/site-access` (body `{ on: boolean }`, superadmin-gated, logs to `BillingAuditLogEntry`).

- [ ] **Step 1: Write the failing test using a temp file path**

```ts
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { isMaintenanceModeOn, setMaintenanceMode } from "./killSwitch.js";

test("setMaintenanceMode toggles flag file existence", async () => {
  const flagPath = path.join(os.tmpdir(), `maint-test-${Date.now()}.flag`);
  process.env.MAINTENANCE_FLAG_PATH = flagPath;
  assert.equal(await isMaintenanceModeOn(), false);
  await setMaintenanceMode(true);
  assert.equal(await isMaintenanceModeOn(), true);
  await setMaintenanceMode(false);
  assert.equal(await isMaintenanceModeOn(), false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @icp/server test`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `killSwitch.ts`**

`isMaintenanceModeOn()`: `fs.promises.access(env.MAINTENANCE_FLAG_PATH)` → true, catch → false. `setMaintenanceMode(on)`: `on` ? `fs.promises.writeFile(path, "")` : `fs.promises.rm(path, { force: true })`.

- [ ] **Step 4: Run test to verify it passes**

Run: same as Step 2.
Expected: PASS.

- [ ] **Step 5: Add the two routes in `routes.ts`**

`GET /admin/site-access` returns `{ on: await isMaintenanceModeOn() }`. `POST /admin/site-access` validates body, calls `setMaintenanceMode`, writes a `BillingAuditLogEntry` (`action: "site_access.blocked"` or `"site_access.unblocked"`).

- [ ] **Step 6: Add `MAINTENANCE_FLAG_PATH` to env schema**

Default: `/opt/icp-website/shared/maintenance.flag` — but overridable for local dev/testing.

- [ ] **Step 7: Write the nginx maintenance page**

`deploy/nginx/maintenance.html`: static page, no JS, "This site is temporarily unavailable." No scripts, no cache-busting needed (nginx serves it directly, not through the app).

- [ ] **Step 8: Modify `deploy/nginx/icp-website.conf` to check the flag**

Add near the top of the `443` server block:
```nginx
if (-f /opt/icp-website/shared/maintenance.flag) {
    return 503;
}
error_page 503 /maintenance.html;
location = /maintenance.html {
    root /opt/icp-website/shared;
    internal;
}
```
Place the `if` before the existing `location /api/` and `location /` blocks so it short-circuits everything, confirming nginx's `if` returning `503` here does short-circuit to `error_page` before reaching the proxy blocks (standard nginx behavior — `return` inside `if` triggers `error_page` same as elsewhere in the block). Copy `maintenance.html` to `/opt/icp-website/shared/maintenance.html` as part of deploy (note in Task 9).

- [ ] **Step 9: Commit**

```bash
git add apps/server/src/modules/billing/killSwitch.ts apps/server/src/modules/billing/routes.ts apps/server/src/config/env.ts deploy/nginx/icp-website.conf deploy/nginx/maintenance.html apps/server/src/modules/billing/killSwitch.test.ts
git commit -m "feat: add nginx-enforced kill switch for production site"
```

---

### Task 7: DigitalOcean stats endpoint (cached, rate-limited)

**Files:**
- Create: `apps/server/src/modules/billing/doStats.ts`
- Modify: `apps/server/src/modules/billing/routes.ts`
- Modify: `apps/server/src/config/env.ts` (add `DO_API_TOKEN`, `DO_DROPLET_ID`, `DO_SPACES_BUCKET`)
- Test: `apps/server/src/modules/billing/doStats.test.ts`

**Interfaces:**
- Produces: `getCachedDoStats(): Promise<{ cpuPercent: number, ramUsedBytes: number, ramTotalBytes: number, diskUsedBytes: number, diskTotalBytes: number, spacesUsedBytes: number }>` (in-memory cache, 45s TTL); route `GET /api/billing/do-stats` (public, rate-limited via `express-rate-limit`, e.g. 30 requests/min/IP — generous since the cache absorbs repeat load, this just caps abuse).

- [ ] **Step 1: Write the failing test for cache behavior**

```ts
import test from "node:test";
import assert from "node:assert/strict";
import { getCachedDoStats, __resetDoStatsCacheForTest } from "./doStats.js";

test("getCachedDoStats returns cached value within TTL without refetching", async () => {
  __resetDoStatsCacheForTest();
  let fetchCount = 0;
  const first = await getCachedDoStats({ fetchImpl: async () => { fetchCount++; return { cpuPercent: 10 }; } });
  const second = await getCachedDoStats({ fetchImpl: async () => { fetchCount++; return { cpuPercent: 99 }; } });
  assert.equal(fetchCount, 1);
  assert.equal(second.cpuPercent, 10);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @icp/server test`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `doStats.ts`**

Module-level cache variable `{ value, fetchedAt }`. `getCachedDoStats({ fetchImpl } = {})`: if cache fresh (< 45s old), return cached value; else call `fetchImpl` (defaulting to the real DO API calls — droplet metrics via `GET https://api.digitalocean.com/v2/monitoring/metrics/droplet/cpu` etc., or simpler: `GET /v2/droplets/{id}` for basic info plus the monitoring endpoints for live CPU/mem/disk; Spaces usage via `ListObjectsV2` with `--query` style aggregation using the existing `@aws-sdk/client-s3` client pointed at the Spaces endpoint, summing `Size` across all objects — note this can be slow/expensive for large buckets, so cache TTL matters even more here), store in cache, return. Export `__resetDoStatsCacheForTest` for test isolation only.

- [ ] **Step 4: Run test to verify it passes**

Run: same as Step 2.
Expected: PASS.

- [ ] **Step 5: Add the route with rate limiting**

`GET /api/billing/do-stats`, no guard (public — it's informational infra health, not secret), wrapped in an `express-rate-limit` instance (30/min/IP). Calls `getCachedDoStats()` with no override (uses real fetch).

- [ ] **Step 6: Add env vars**

`DO_API_TOKEN: z.string().min(1)`, `DO_DROPLET_ID: z.string().min(1)`, `DO_SPACES_BUCKET: z.string().min(1)` (if distinct from existing `S3_BUCKET` — likely the same value, reuse `env.S3_BUCKET` and existing S3 client from `lib/s3.ts` instead of duplicating config).

- [ ] **Step 7: Manual verification against real DO API**

Run: `curl localhost:4000/api/billing/do-stats` twice in quick succession.
Expected: both return 200 with the same `cpuPercent` etc. (second served from cache); check server logs show only one outbound DO API call.

- [ ] **Step 8: Commit**

```bash
git add apps/server/src/modules/billing/doStats.ts apps/server/src/modules/billing/routes.ts apps/server/src/config/env.ts apps/server/src/modules/billing/doStats.test.ts
git commit -m "feat(server): add cached, rate-limited DigitalOcean stats endpoint"
```

---

### Task 8: Invoice PDF export + audit log listing

**Files:**
- Create: `apps/server/src/modules/billing/pdf.ts`
- Modify: `apps/server/src/modules/billing/routes.ts`
- Modify: `apps/server/package.json` (add `pdf-lib` dependency)
- Test: `apps/server/src/modules/billing/pdf.test.ts`

**Interfaces:**
- Produces: `renderInvoicePdf(invoice: { year: number, month: number, amountCents: number, status: string, paidAt: Date | null }): Promise<Uint8Array>`; route `GET /api/billing/admin/invoices/:id/pdf` (superadmin-gated, streams the PDF with `Content-Type: application/pdf`); route `GET /api/billing/admin/audit-log` (superadmin-gated, paginated list of `BillingAuditLogEntry`, newest first).

- [ ] **Step 1: Add `pdf-lib` dependency**

Run: `pnpm --filter @icp/server add pdf-lib`

- [ ] **Step 2: Write the failing test**

```ts
import test from "node:test";
import assert from "node:assert/strict";
import { renderInvoicePdf } from "./pdf.js";

test("renderInvoicePdf produces a non-empty PDF buffer", async () => {
  const bytes = await renderInvoicePdf({ year: 2026, month: 3, amountCents: 500000, status: "Unpaid", paidAt: null });
  assert.ok(bytes.length > 0);
  assert.equal(String.fromCharCode(...bytes.slice(0, 5)), "%PDF-");
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm --filter @icp/server test`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `pdf.ts`**

Use `pdf-lib`'s `PDFDocument.create()`, add one page, draw the invoice period (`year`/`month`), amount (formatted from cents), status, and paid date if present as text. Return `await doc.save()`.

- [ ] **Step 5: Run test to verify it passes**

Run: same as Step 3.
Expected: PASS.

- [ ] **Step 6: Implement the two routes**

PDF route: fetch invoice by id (404 if missing), call `renderInvoicePdf`, set `Content-Type: application/pdf` and `Content-Disposition: attachment; filename="invoice-YYYY-MM.pdf"`, send bytes. Audit log route: `prisma.billingAuditLogEntry.findMany({ orderBy: { occurredAt: "desc" }, take: 50 })` (simple cap, no need for full pagination UI in v1 per spec's scope).

- [ ] **Step 7: Commit**

```bash
git add apps/server/src/modules/billing/pdf.ts apps/server/src/modules/billing/routes.ts apps/server/package.json apps/server/src/modules/billing/pdf.test.ts
git commit -m "feat(server): add invoice PDF export and audit log listing"
```

---

### Task 9: Email notification on new invoice generation

**Files:**
- Modify: `apps/server/src/lib/mail.ts`
- Modify: `apps/server/src/modules/billing/invoiceGeneration.ts`
- Modify: `apps/server/src/config/env.ts` (add `BILLING_NOTIFY_EMAIL` if distinct from `CONTACT_EMAIL`)

**Interfaces:**
- Consumes: existing `requireSmtpConfig`/nodemailer transport pattern in `lib/mail.ts`.
- Produces: `sendInvoiceGeneratedMail(invoice: { year: number, month: number, amountCents: number }): Promise<void>` added to `lib/mail.ts`, called from `generateInvoiceForMonth` only on first creation (not on idempotent re-fetch).

- [ ] **Step 1: Implement `sendInvoiceGeneratedMail` in `mail.ts`**

Follow the existing pattern (`requireSmtpConfig`/`requireInquirySmtpConfig` style) — add a `requireBillingSmtpConfig` if a distinct "from"/"to" is needed, or reuse `REGISTER_SMTP_FROM`/`CONTACT_EMAIL` if that's acceptable (builder's call — no new env var needed if reusing existing ones is fine).

- [ ] **Step 2: Wire into `generateInvoiceForMonth`**

Only call `sendInvoiceGeneratedMail` in the success branch of `prisma.invoice.create` (not the `P2002` conflict-recovery branch) so re-running backfill/cron doesn't re-send mail for existing invoices.

- [ ] **Step 3: Manual verification**

Run: trigger `generateInvoiceForMonth` for a new month locally with real SMTP env vars set, confirm email arrives.
Expected: one email received per new invoice generated, none on idempotent re-calls.

- [ ] **Step 4: Commit**

```bash
git add apps/server/src/lib/mail.ts apps/server/src/modules/billing/invoiceGeneration.ts apps/server/src/config/env.ts
git commit -m "feat(server): send email notification when a new invoice is generated"
```

---

### Task 10: `apps/billing` — public billing site scaffold + Overview page

**Files:**
- Create: `apps/billing/package.json`, `apps/billing/vite.config.ts`, `apps/billing/index.html`, `apps/billing/tsconfig.json`, `apps/billing/postcss.config.mjs` (copy/adapt from `apps/web`'s equivalents)
- Create: `apps/billing/src/main.tsx`
- Create: `apps/billing/src/app/pages/Overview.tsx`
- Create: `apps/billing/src/app/lib/api.ts` (fetch wrapper hitting `/api/billing/*`)
- Modify: root `package.json` (workspaces already glob `apps/*`, no change needed — confirm) and `pnpm-workspace.yaml` if it doesn't already glob `apps/*`

**Interfaces:**
- Consumes: `GET /api/billing/overview` (Task 4), `GET /api/billing/do-stats` (Task 7).
- Produces: nothing consumed by later tasks except the shared `api.ts` fetch wrapper pattern (reused by Tasks 11-12).

- [ ] **Step 1: Scaffold the Vite app**

Copy `apps/web/vite.config.ts`, `postcss.config.mjs`, `tsconfig.json` into `apps/billing/`, adjusting only the app name in `package.json` (`@icp/billing`). Reuse the same Tailwind/React plugin setup — no new build tooling decisions needed.

- [ ] **Step 2: Confirm workspace glob picks up the new app**

Run: `cat pnpm-workspace.yaml`
Expected: already includes `apps/*` (per root `package.json` workspaces field seen earlier) — if `pnpm-workspace.yaml` separately restricts this, widen it.

- [ ] **Step 3: Implement `api.ts`**

`fetchBillingOverview(): Promise<{ outstandingBalanceCents: number, nextBillingDate: string, paymentMethods: PaymentMethod[] }>` — plain `fetch` against `/api/billing/overview`, relative URL (same pattern as how `apps/web` likely calls `/api/...` — confirm against an existing `apps/web/src/app/lib` fetch helper and mirror it).

- [ ] **Step 4: Implement `Overview.tsx`**

Renders outstanding balance (formatted from cents to currency display), next billing date, and the DO stats (CPU/RAM/disk/Spaces) fetched from `/api/billing/do-stats`. No payment-method detail here (that's Task 11) — just a summary.

- [ ] **Step 5: Run dev server and manually verify**

Run: `pnpm --filter @icp/billing run dev`
Expected: page loads, shows live outstanding balance and DO stats from the local server (Tasks 4 & 7 must be running).

- [ ] **Step 6: Commit**

```bash
git add apps/billing/
git commit -m "feat(billing): scaffold public billing app with overview page"
```

---

### Task 11: `apps/billing` — Invoices and Payment Methods pages

**Files:**
- Create: `apps/billing/src/app/pages/Invoices.tsx`
- Create: `apps/billing/src/app/pages/PaymentMethods.tsx`
- Modify: `apps/billing/src/app/lib/api.ts`
- Modify: `apps/billing/src/main.tsx` (routing)

**Interfaces:**
- Consumes: `GET /api/billing/invoices` (Task 4), `GET /api/billing/overview`'s `paymentMethods` field (Task 4).

- [ ] **Step 1: Add `fetchInvoices()` to `api.ts`**

`fetchInvoices(): Promise<Invoice[]>` against `/api/billing/invoices`.

- [ ] **Step 2: Implement `Invoices.tsx`**

List each invoice (year/month, amount, Paid/Unpaid badge). Sorted newest-first or oldest-first — oldest-first reads more naturally for "since March 2026" (builder's call, no spec requirement either way).

- [ ] **Step 3: Implement `PaymentMethods.tsx`**

Renders each payment method's `type`/`label`/`details`, plus its `imageUrl` as an `<img>` when present (e.g. a QRPh QR code).

- [ ] **Step 4: Wire up routing in `main.tsx`**

Simple route table (React Router or a minimal in-house switch, matching whatever `apps/web` already uses — check `apps/web/src/main.tsx` and mirror it).

- [ ] **Step 5: Manual verification**

Run: `pnpm --filter @icp/billing run dev`, navigate to invoices and payment methods pages.
Expected: both render real data from the local server.

- [ ] **Step 6: Commit**

```bash
git add apps/billing/
git commit -m "feat(billing): add invoices and payment methods pages"
```

---

### Task 12: `apps/admin` — scaffold, login, and overview

**Files:**
- Create: `apps/admin/package.json`, `apps/admin/vite.config.ts`, `apps/admin/index.html`, `apps/admin/tsconfig.json`, `apps/admin/postcss.config.mjs`
- Create: `apps/admin/src/main.tsx`
- Create: `apps/admin/src/app/pages/Login.tsx`
- Create: `apps/admin/src/app/pages/Overview.tsx`
- Create: `apps/admin/src/app/lib/api.ts` (fetch wrapper with bearer token attach, token stored in-memory + `sessionStorage`)
- Create: `apps/admin/src/app/lib/authContext.tsx` (holds superadmin token, redirects to Login if absent)

**Interfaces:**
- Consumes: `POST /api/billing/admin/login` (Task 3), `GET /api/billing/overview`, `GET /api/billing/do-stats` (public, reused here too).
- Produces: `useAuth()` hook exposing `{ token, login, logout }`, consumed by Tasks 13-14 for attaching the bearer token to admin-only requests.

- [ ] **Step 1: Scaffold the Vite app**

Same pattern as Task 10 Step 1, package name `@icp/admin`.

- [ ] **Step 2: Implement `authContext.tsx`**

Token stored in `sessionStorage` (cleared on tab close — reasonable for a sole-superadmin, infrequently-used dashboard; not `localStorage`, which would persist indefinitely). `login(email, password)` calls the login API, stores token on success. `logout()` clears it. A route guard component redirects to `/login` when no token present.

- [ ] **Step 3: Implement `Login.tsx`**

Email/password form, calls `useAuth().login`, shows error on 401.

- [ ] **Step 4: Implement `Overview.tsx`**

Same data as the public billing Overview (Task 10) plus "last payment received" (derive from most recent `Invoice` with `status: Paid`, sorted by `paidAt` — this requires `GET /api/billing/overview` to additionally return `lastPaymentReceivedAt`, or a small addition to that endpoint in Task 4; note as a small follow-up to Task 4's response shape rather than a new endpoint).

- [ ] **Step 5: Manual verification**

Run: `pnpm --filter @icp/admin run dev`, log in with the seeded superadmin credentials, confirm Overview renders.
Expected: login succeeds with correct credentials, fails with wrong ones; Overview shows real data once authenticated.

- [ ] **Step 6: Commit**

```bash
git add apps/admin/
git commit -m "feat(admin): scaffold admin app with login and overview"
```

---

### Task 13: `apps/admin` — Payment Methods, Subscription, Invoices (mark paid, PDF)

**Files:**
- Create: `apps/admin/src/app/pages/PaymentMethods.tsx`
- Create: `apps/admin/src/app/pages/Subscription.tsx`
- Create: `apps/admin/src/app/pages/Invoices.tsx`
- Modify: `apps/admin/src/app/lib/api.ts`
- Modify: `apps/admin/src/main.tsx` (routing)

**Interfaces:**
- Consumes: all `/api/billing/admin/*` CRUD routes from Task 4 (payment methods, subscription) and Task 8 (invoice PDF, mark-paid from Task 4).

- [ ] **Step 1: Add authenticated fetch helpers to `api.ts`**

`createPaymentMethod`, `updatePaymentMethod`, `deletePaymentMethod`, `updateSubscription`, `markInvoicePaid`, `downloadInvoicePdf` — all attach `Authorization: Bearer <token>` from `useAuth()`.

- [ ] **Step 2: Implement `PaymentMethods.tsx`**

List + add/edit/delete form, matching the `PaymentMethod` shape from Task 4's schema. For QRPh (or any method needing an image), the form includes a file input: on selection, call `POST /api/billing/admin/payment-methods/upload-url` to get a presigned URL, then `uploadToPresignedUrl` (copy the existing helper from `apps/web/src/app/lib/uploads.ts` into `apps/admin/src/app/lib/uploads.ts` — same logic, new app, no shared package currently exists for it) to PUT the file directly to Spaces, then save the returned public URL into the `imageUrl` field before submitting the payment method form.

- [ ] **Step 3: Implement `Subscription.tsx`**

Shows current amount, a form to set a new amount, with copy clarifying it takes effect next billing cycle (per spec decision) — this is a UI-level requirement from the spec, worth stating explicitly in the component so a user reading the page understands the behavior.

- [ ] **Step 4: Implement `Invoices.tsx`**

List with "Mark as Paid" button per Unpaid invoice, "Download PDF" link per invoice.

- [ ] **Step 5: Manual verification**

Run: `pnpm --filter @icp/admin run dev`, exercise add payment method, change subscription amount, mark an invoice paid, download its PDF.
Expected: each action succeeds and is reflected on reload; the public billing site (Task 10/11, running concurrently) reflects the change (e.g. outstanding balance drops after marking paid).

- [ ] **Step 6: Commit**

```bash
git add apps/admin/
git commit -m "feat(admin): add payment methods, subscription, and invoice management pages"
```

---

### Task 14: `apps/admin` — Audit Log and Site Access (kill switch) pages

**Files:**
- Create: `apps/admin/src/app/pages/AuditLog.tsx`
- Create: `apps/admin/src/app/pages/SiteAccess.tsx`
- Modify: `apps/admin/src/app/lib/api.ts`
- Modify: `apps/admin/src/main.tsx` (routing)

**Interfaces:**
- Consumes: `GET /api/billing/admin/audit-log` (Task 8), `GET`/`POST /api/billing/admin/site-access` (Task 6).

- [ ] **Step 1: Add fetch helpers**

`fetchAuditLog()`, `fetchSiteAccessStatus()`, `setSiteAccess(on: boolean)`.

- [ ] **Step 2: Implement `AuditLog.tsx`**

Simple reverse-chronological list of `action` + `details` + `occurredAt`.

- [ ] **Step 3: Implement `SiteAccess.tsx`**

Shows current status (blocked/active) with a clear, deliberately-not-one-click toggle (e.g. a confirm step) given the blast radius — this is the production kill switch, a misclick takes down the live site.

- [ ] **Step 4: Manual verification**

Run: toggle site access on, confirm (via `curl -I https://icpfnetengineering.com` in a deployed/staging context, or by checking the flag file locally and that the local nginx config change from Task 6 responds with the maintenance page) that access is blocked; toggle off, confirm restored. Local-only verification: confirm the flag file is created/removed at the configured path when the toggle is used, since full nginx verification needs the deploy environment.

- [ ] **Step 5: Commit**

```bash
git add apps/admin/
git commit -m "feat(admin): add audit log and site access (kill switch) pages"
```

---

### Task 15: Nginx configs for new subdomains + deploy documentation

**Files:**
- Create: `deploy/nginx/billing.icpfnetengineering.com.conf`
- Create: `deploy/nginx/admin.icpfnetengineering.com.conf`
- Modify: `deploy/README.md`

**Interfaces:**
- Consumes: the wildcard cert paths already used in `deploy/nginx/icp-website.conf`; `apps/billing/dist` and `apps/admin/dist` build outputs from Tasks 10-14.

- [ ] **Step 1: Write `billing.icpfnetengineering.com.conf`**

Mirror `icp-website.conf`'s structure: HTTP→HTTPS redirect, `server_name billing.icpfnetengineering.com`, same `ssl_certificate`/`ssl_certificate_key` (wildcard cert covers it), `root` pointed at the `apps/billing` dist path under the same `current`-symlink release convention used for `apps/web`, `location /api/` proxied to the same `127.0.0.1:4000` backend (shared server, since `/api/billing/*` routes live in the same Express app), `location /` with `try_files $uri $uri/ /index.html` for SPA routing.

- [ ] **Step 2: Write `admin.icpfnetengineering.com.conf`**

Same pattern, `server_name admin.icpfnetengineering.com`, root pointed at `apps/admin` dist. Consider adding IP allowlisting or at minimum confirming this is intentionally internet-reachable (auth-gated, not network-gated) per the spec's "can only be accessed by super admin credentials" — the spec specifies credential-based access, not network restriction, so no IP allowlist is added unless the user asks; note this as a deliberate scope boundary in the config's comments.

- [ ] **Step 3: Update `deploy/README.md`**

Document: the two new dist roots and how they map to release directories; the `shared/maintenance.flag` and `shared/maintenance.html` paths; the new env vars from Tasks 2/6/7 that must be set in `shared/.env`; that the build step now also runs `pnpm --filter @icp/billing run build` and `pnpm --filter @icp/admin run build` alongside the existing web build.

- [ ] **Step 4: Commit**

```bash
git add deploy/
git commit -m "feat(deploy): add nginx configs for billing and admin subdomains"
```

---

### Task 16: End-to-end manual verification pass

**Files:** none (verification only)

- [ ] **Step 1: Full local boot**

Run: `pnpm run dev` (starts both `web` and `server` per existing root script) plus `pnpm --filter @icp/billing run dev` and `pnpm --filter @icp/admin run dev` in separate terminals.

- [ ] **Step 2: Walk the full flow**

Log into admin, add a payment method of each type, confirm it appears on the public billing site. Change the subscription amount, confirm existing invoices are untouched and the next generated invoice uses the new amount (can force this by temporarily adjusting the system clock or by directly invoking `generateInvoiceForMonth` for a future month in a REPL/script). Mark an invoice paid, confirm the public outstanding balance drops and the invoice list reflects Paid status. Download a PDF. View the audit log and confirm all the above actions are listed. Toggle the kill switch flag and confirm the file is created/removed as expected.

- [ ] **Step 3: Confirm existing site untouched**

Run: `pnpm --filter @icp/web run dev`, click through a few existing pages.
Expected: no regressions — this plan added a new module and routes but did not modify any existing `apps/web` or existing server module code.

- [ ] **Step 4: Request final review**

Use superpowers:requesting-code-review for a whole-branch review before merge, per that skill's process.
