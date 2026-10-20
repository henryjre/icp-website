# Zero-downtime production deployment

Production uses immutable releases under `/opt/icp-website/releases`, an atomic
`/opt/icp-website/current` symlink, two PM2 cluster workers, and a shared web
asset generation. GitHub Actions invokes `scripts/deploy-production.sh`; do not
run that script directly unless the repository checkout has already been fetched
to the intended commit and the deployment lock is held.

## One-time bootstrap

The droplet must already have Node 22, pnpm 11.3.0, PM2, Nginx, the `deploy`
user, its GitHub deploy key, and `/opt/icp-website/.env`. From the existing
checkout, run:

```bash
sudo bash scripts/bootstrap-zero-downtime.sh
```

The bootstrap adds a persistent 2 GiB `/swapfile`, creates the release layout,
copies the environment to `shared/.env`, builds the first release, converts PM2
to two cluster workers, validates Nginx, and reloads it. It preserves a timestamped
copy of the prior Nginx site and environment file, then leaves the legacy checkout
in place. After bootstrap, edit `shared/.env`; the legacy root `.env` is a symlink
to that file.

Verify afterward:

```bash
readlink -f /opt/icp-website/current
readlink -f /opt/icp-website/web-assets-current
sudo -u deploy -H pm2 list
curl --fail http://127.0.0.1:4000/health/ready
sudo nginx -t
```

Only after those checks and one successful Actions deployment should the unused
legacy root files be removed. Keep `repo`, `releases`, `shared`, `current`,
`web-assets-current`, `.env`, and `.deploy.lock`.

## Billing and admin subdomains

Two additional Vite SPAs are served from the same release, behind their own
Nginx server blocks:

- `deploy/nginx/billing.icpfnetengineering.com.conf` serves
  `apps/billing` at `billing.icpfnetengineering.com`.
- `deploy/nginx/admin.icpfnetengineering.com.conf` serves
  `apps/admin` at `admin.icpfnetengineering.com`.

Both follow the same release convention as `icp-website.conf`: `root` points
at the app's `dist` directory under the `current` symlink, i.e.
`/opt/icp-website/current/apps/billing/dist` and
`/opt/icp-website/current/apps/admin/dist`. Because `current` is re-pointed
atomically on each deploy (see `scripts/deploy-production.sh`), both dist
roots flip to the new release at the same instant as `apps/web`.

Neither config needs its own TLS certificate: both reuse the existing
wildcard cert already referenced by `icp-website.conf`
(`/etc/letsencrypt/live/icpf-wildcard/{fullchain,privkey}.pem`), which covers
`*.icpfnetengineering.com`.

`location /api/` on both subdomains proxies to the same `127.0.0.1:4000`
backend as the main site — `/api/billing/*` routes live in the same Express
app (`apps/server`), not a separate service. Both also use
`try_files $uri $uri/ /index.html` for SPA (React Router) client-side
routing.

`admin.icpfnetengineering.com.conf` intentionally has no IP allowlist: the
spec gates that surface by superadmin credentials (login + JWT), not network
origin, so access control lives in the app, not Nginx. This is documented in
the config itself as a deliberate choice.

The build step on the droplet (currently run manually/via
`scripts/deploy-production.sh`, which builds `@icp/web`) must also build the
two new apps so their `dist/` output exists under the release directory
before Nginx can serve them:

```bash
pnpm --filter @icp/billing run build
pnpm --filter @icp/admin run build
```

### Maintenance kill switch

The kill switch used by `icp-website.conf` (for the main site only — not the
billing/admin subdomains) is driven by two paths under the shared,
release-independent directory:

- `shared/maintenance.flag` — presence of this file flips `icp-website.conf`
  into maintenance mode (HTTP 503) for every request except the maintenance
  page itself. It's toggled by the admin "site access" (kill switch) feature,
  reading/writing the path from `MAINTENANCE_FLAG_PATH` (see below).
- `shared/maintenance.html` — the static page served while the flag is
  present, mapped via nginx's `error_page 503 /maintenance.html;` with
  `root /opt/icp-website/shared;`.

Both live in `shared/`, not inside a release directory, so toggling the
switch is not undone or reset by the next deploy.

### New environment variables (`shared/.env`)

In addition to the variables already documented in the repo root
`README.md`, production's `shared/.env` must also set:

- `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD_HASH`, `SUPERADMIN_JWT_SECRET` —
  superadmin credential for the admin app's login (see root `README.md` for
  how to generate the password hash). This is a separate credential from any
  `User` row with the `admin` role.
- `MAINTENANCE_FLAG_PATH` — filesystem path to the kill-switch flag file;
  defaults to `/opt/icp-website/shared/maintenance.flag`, matching the path
  `icp-website.conf` checks, so it normally does not need to be overridden.
- `DO_API_TOKEN`, `DO_DROPLET_ID` — DigitalOcean API token and droplet ID
  used by the admin overview page to display droplet stats.
- `HITPAY_API_KEY` — HitPay Business API Key, sent as the
  `X-BUSINESS-API-KEY` header when creating payment requests. Use the real
  production key for go-live, a sandbox key for staging/dev.
- `HITPAY_WEBHOOK_SALT` — HitPay webhook salt, used to verify the
  `Hitpay-Signature` HMAC header on incoming webhook callbacks to
  `POST /api/billing/webhooks/hitpay`. Must match the salt shown for the
  webhook registered in HitPay's dashboard (see below).
- `BILLING_APP_URL` — base origin of the billing SPA (`apps/billing`), used
  to build the URL HitPay redirects the client back to after checkout. This
  is deliberately a separate variable from `PUBLIC_SITE_URL`: the billing
  app is a different host (`https://billing.icpfnetengineering.com` in
  production) from the main site, and reusing `PUBLIC_SITE_URL` would send
  clients back to a host with no `/pay` route.

Before the first deploy of this branch, make sure `shared/.env` has all of
the above set (`SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD_HASH`,
`SUPERADMIN_JWT_SECRET`, `MAINTENANCE_FLAG_PATH`, `DO_API_TOKEN`,
`DO_DROPLET_ID`, `HITPAY_API_KEY`, `HITPAY_WEBHOOK_SALT`, `BILLING_APP_URL`).

**HitPay webhook registration — billing subdomain, not the apex:** when
registering the webhook URL in HitPay's dashboard, it must point at the
**billing** subdomain, e.g.
`https://billing.icpfnetengineering.com/api/billing/webhooks/hitpay` (the
general shape is `<billing-app-origin>/api/billing/webhooks/hitpay`) — never
the apex domain (`icpfnetengineering.com`). The apex's Nginx maintenance
kill switch (see above) returns 503 for every `/api/*` request while
engaged, including the webhook path, and there is no retry/redelivery layer
in this codebase to recover a webhook delivered to a 503'd URL — it would be
silently lost. This matters most exactly when a client is paying to clear
an overdue balance that triggers the kill switch to be lifted, so getting
this registration wrong would silently break the one payment that matters
most.

### Seeding the initial subscription amount

There is no `SubscriptionConfig` row in a fresh database, and nothing
creates one automatically. The server tolerates this at boot (billing
startup — the invoice backfill and monthly cron — is isolated in its own
try/catch so a missing `SubscriptionConfig` only degrades billing
features, not the whole server), but invoice generation needs one to exist
before it runs.

After the first successful deploy, log into the admin dashboard
(`admin.icpfnetengineering.com`) and set the starting amount via the
Subscription page. `PUT /admin/subscription` does a plain `create` with no
dependency on a prior row, so this works identically whether it is the
first row ever created or a later change — no separate seed script or
migration is needed. Do this before the 1st of the next month, since the
billing cron will attempt to generate an invoice then regardless of
whether the amount has been set yet (and will simply fail/log an error
until it has).

## Rollback and migrations

Activation failures automatically restore the previous release and asset
symlinks, then reload and health-check PM2. Database migrations are never
reversed, so automated deployments accept expand-only migrations. Destructive
contract migrations require a separately scheduled maintenance procedure.
