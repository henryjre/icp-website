# Billing & Admin Dashboard — Design

## Intent and why

A single client has been invoiced monthly since March 2026 and has not paid.
There is currently no infrastructure to show the client what they owe, how to
pay it, or to let the business operator (the user, sole admin) manage billing,
payment methods, or react to non-payment. This project builds that
infrastructure across two new subdomains plus one small addition to the
existing production site, all served from the same DigitalOcean droplet that
already hosts `icpfnetengineering.com`.

No payment gateway is used. The business owner has decided to avoid
transaction fees and subscription costs; payment happens out-of-band (bank
transfer, QRPh, e-wallet) directly to the operator, and confirmation is
**manual** — the admin marks an invoice as paid after seeing the money land.
Live balances and statuses are computed and displayed automatically from that
manual confirmation, not from any gateway webhook.

## Goals

- A public, no-login billing site (`billing.icpfnetengineering.com`) the
  client can visit to see what's owed and how to pay it.
- A superadmin-only dashboard (`admin.icpfnetengineering.com`) to manage
  payment methods, the subscription amount, invoice confirmation, and a
  production-site kill switch.
- Monthly invoices auto-generate starting from March 2026 (backfilled on
  first run), each carrying the subscription amount in effect at the time.
- A single cumulative "Pay Now" balance on the public site that is the sum of
  all unpaid invoices.
- Live (short-cached) visibility into the droplet's CPU/RAM/disk and
  DigitalOcean Spaces remaining storage, shown to the client as "what your
  subscription pays for."
- A hard, non-bypassable way to block all access to
  `icpfnetengineering.com` from the admin side, enforced at nginx so there is
  no client-reachable code path that can remove it.

## Non-goals

- No payment gateway integration (HitPay, PayMongo, Xendit, etc.) in this
  phase. Explicitly rejected for fees and monthly subscription cost.
- No automatic payment detection/reconciliation (e.g. bank API polling, GCash
  webhook). Confirmation is a manual admin action.
- No client login/account system. The billing site is informational and
  unauthenticated; only the admin authenticates.
- No multi-client/multi-tenant billing. This is built for exactly one client
  relationship; the data model should not be artificially generalized beyond
  what's needed to not paint the single-client assumption into a corner on
  obvious things (e.g. a `clientId`-shaped foreign key is fine; a full tenant
  system is not in scope).

## Anti-goals (would make this a failure even if "working")

- A block page that can be bypassed by viewing cached pages, hitting the API
  directly, or any client-side trick. The block must be enforced by nginx
  before any app code runs.
- A DigitalOcean API token exposed to the browser, or a live-stats endpoint
  that is unprotected against repeated/scripted requests.
- An admin dashboard reachable without authentication, or reachable from the
  public internet without being gated behind the existing auth system's
  `admin` role.
- Invoice/balance figures that drift from the manual paid/unpaid source of
  truth (e.g. a cached total that doesn't update when admin marks something
  paid).

## Constraints

- Must run on the existing droplet, behind the existing nginx, using the
  existing Postgres + Prisma + Express (`@icp/server`) and React
  (`@icp/web`) stack already in this monorepo — no new infra, no new
  database, no new deployment target.
- `icpfnetengineering.com` already serves via nginx with a wildcard TLS cert
  (`icpf-wildcard`) covering `*.icpfnetengineering.com`, so both new
  subdomains need only new nginx `server {}` blocks, no new certificates.
- The existing auth system (`apps/server/src/modules/auth`) already has JWT
  access/refresh tokens, password hashing, rate limiting, and an `admin`
  role on `User`. Billing/admin-dashboard auth reuses the underlying
  mechanics (JWT issuance, password hashing, rate limiting) but is a
  **separate credential from the existing `admin` role** — see decision
  below.
- DigitalOcean API token and any other secrets are environment variables
  only (per user decision), consistent with existing `config/env.ts` pattern.

## Decisions made in conversation

**Payment methods shown to client:** bank account/account number, QRPh QR
code, e-wallet details. All manually configured by admin (add/edit/delete),
no gateway.

**Confirmation model:** fully manual. Admin sees the money arrive (bank app,
GCash app, etc. — outside this system) and clicks "mark as paid" in admin.
That flips the invoice status and the public Paid/Unpaid + outstanding
balance update immediately from that.

**Outstanding balance / Pay Now:** one cumulative figure on the public site =
sum of all unpaid invoice amounts since March 2026. It grows every month a
new invoice is generated while prior ones remain unpaid.

**Invoices:** one per calendar month since March 2026, each an individual
record with its own amount (the subscription amount in effect when it was
generated) and Paid/Unpaid status, shown as a list to the client.

**Subscription amount changes:** admin can edit the monthly amount; the
change takes effect on the *next* billing cycle's invoice generation, not
retroactively.

**Live infra stats:** Droplet CPU/RAM/disk and Spaces remaining storage are
fetched from the DigitalOcean API server-side only, cached ~30–60s, and
served to the public billing page through the app's own backend endpoint
(never calling DO directly from the browser, never exposing the token). This
both protects the token and acts as the spam/rate-limit protection the user
asked for — repeated page loads within the cache window hit the cache, not
the DO API.

**Production kill switch:** admin dashboard can toggle site access off.
Mechanism: admin backend writes/removes a flag file on the shared droplet
filesystem. Nginx checks for the flag on every request to
`icpfnetengineering.com` and, if present, serves a static "access suspended"
page for literally all requests — including `/api/` — instead of proxying
anywhere. Because enforcement happens in nginx before any application code
runs, there is no client-reachable toggle, script, or cached state that can
remove the block; only the admin dashboard (by deleting the flag file) can.
This is viable specifically because admin and production share one droplet,
so the toggle is a local file operation, not a remote/SSH call.

The flag file **must** live under `/opt/icp-website/shared/` (confirmed in
`deploy/README.md` as the directory that survives releases — it already
holds `shared/.env`), not under `releases/<n>/`. Deploys swap the `current`
symlink to a new immutable release directory; a flag stored inside a
release would be silently lost (un-blocking production) or orphaned
(permanently blocking it) on the next deploy. Nginx's `root` and the flag
check both need to reference the stable `shared/` or `current` path, not a
specific release.

**Superadmin credential:** the billing/admin dashboard is gated by a
credential distinct from the existing site's `admin`-role `User` accounts.
It is seeded from environment variables (e.g. `SUPERADMIN_EMAIL` /
`SUPERADMIN_PASSWORD_HASH` or equivalent), not created through the existing
registration/invite flow, and existing `admin`-role users get no access to
billing, payment methods, or the kill switch purely by virtue of their
site role. This avoids silently granting invoice-editing and
production-blocking power to any current or future content-admin account.

**Admin dashboard scope, as decided:**
- Overview (mirrors public overview from admin's side: outstanding balance,
  next billing date, last payment received, infra health at a glance)
- Payment methods: add/edit/delete
- Subscription amount editor (effective next cycle)
- Invoice list + manual "mark as paid"
- Invoice PDF export
- Audit log of admin actions (billing-relevant: payment method changes,
  subscription amount changes, invoice paid/unpaid toggles, site
  block/unblock)
- Email notification to admin when a new monthly invoice is generated
- Site block/unblock toggle
- DigitalOcean API token: env var, not managed in UI

## What's left to the builder

- Exact Prisma schema additions (new models for `Invoice`, `PaymentMethod`,
  `Subscription`/billing config, `AuditLogEntry` or reuse/extend the
  existing `Activity` model — builder's call based on what fits the existing
  schema conventions in `apps/server/prisma/schema.prisma`). The superadmin
  credential itself does not need a `User` row at all — builder's call
  whether to model it as a minimal dedicated table (for audit-log
  attribution) or derive identity purely from the env-seeded credential
  without a DB row.
- Whether the two new frontends (`billing.` and `admin.`) are new Vite
  entry points/apps within `apps/web`, or new workspace packages — builder's
  call based on how `apps/web` is currently structured for the single
  existing app, and how routing/build output would map cleanly onto new
  nginx `server {}` blocks serving distinct `dist` roots.
- The exact nginx mechanism for the kill switch (`map` + flag file existence
  check via `if`, or a tiny `error_page`/`try_files` redirect to a static
  suspended page) — functionally equivalent, builder picks based on nginx
  config cleanliness and what's easiest to keep auditable.
- Where the maintenance flag file lives and its permissions, such that the
  Node admin backend process can write/delete it and nginx (running as its
  own user) can read it.
- PDF generation library choice for invoice export (e.g. a Node PDF lib
  already compatible with the existing server stack).
- Mail delivery for the "new invoice generated" notification reuses the
  existing `lib/mail.js` pattern already used for password resets.
- Exact cron/schedule mechanism for monthly invoice generation (e.g.
  `node-cron` in the server process, or a system cron hitting an internal
  endpoint) and the one-time backfill logic to create March–October 2026
  invoices on first deploy. Production runs **two PM2 cluster workers**
  (confirmed in `deploy/README.md`), so an in-process scheduler must not be
  allowed to fire on both workers (e.g. gate on `PM2_INSTANCE_ID === '0'`,
  or use a system cron hitting a single internal endpoint instead of
  in-process scheduling). Regardless of which approach is chosen, invoice
  generation must also be idempotent at the DB level (e.g. a unique
  constraint on `(year, month)` for the invoice record) as a safety net
  against double-firing or re-runs.
- Rate-limiting approach for the DO stats endpoint (likely reuse of the
  `express-rate-limit` pattern already used in the auth module, combined
  with the server-side cache).
- Visual/UI design for both new sites — not specified by the user beyond
  structure; builder or a follow-up design pass decides layout, styling.
