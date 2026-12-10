# Temporary demo server (staging)

Runs a branch at `https://demo.icpfnetengineering.com` on the production droplet,
fully separate from production:

| | Production | Demo |
|---|---|---|
| Folder | `/opt/icp-website` | `/opt/icp-staging` |
| PM2 app / port | `icp-server` / 4000 (4001 during deploys) | `icp-staging` / 4100 |
| Database | production DB | `icp_staging`, own Postgres role |
| S3 | `production/` in the Space | `staging/` in the same Space (`S3_ROOT`) |

`scripts/deploy-staging.sh` refuses to run if the demo `.env` resolves to the
production database, has no `S3_ROOT` (or `S3_ROOT=production`), or reuses the
production JWT secrets.

## One-time setup (as root on the droplet)

1. **DNS:** add an `A` record `demo` pointing at the droplet IP (skip if a `*`
   record exists). The existing `icpf-wildcard` certificate already covers it.

2. **Database:** a separate role, so even a wrong DB name cannot write to production.
   Run with `psql` against the same Postgres host production uses:
   ```sql
   CREATE ROLE icp_staging LOGIN PASSWORD '<new strong password>';
   CREATE DATABASE icp_staging OWNER icp_staging;
   ```

3. **Folders and checkout:**
   ```bash
   install -d -o deploy -g deploy -m 755 /opt/icp-staging
   sudo -u deploy -H git clone git@github.com:henryjre/icp-website.git /opt/icp-staging/repo
   # The demo files live on the branch, not main:
   sudo -u deploy -H git -C /opt/icp-staging/repo fetch origin feat/element-stage-records
   sudo -u deploy -H git -C /opt/icp-staging/repo checkout -B feat/element-stage-records FETCH_HEAD
   ```

4. **Environment:** start from a copy of production, then change the values below.
   ```bash
   install -o deploy -g deploy -m 600 /opt/icp-website/shared/.env /opt/icp-staging/.env
   ```
   ```bash
   # Database: the staging role and database, NOT production
   DATABASE_URL="postgresql://icp_staging:<password>@<db host>:5432/icp_staging?schema=public"
   # remove or comment out every MASTER_DB_* line

   S3_ROOT="staging"
   JWT_ACCESS_SECRET="<new: openssl rand -hex 32>"
   JWT_REFRESH_SECRET="<new: openssl rand -hex 32>"

   VITE_API_BASE_URL="https://demo.icpfnetengineering.com/api"
   VITE_PUBLIC_SITE_URL="https://demo.icpfnetengineering.com"
   PUBLIC_SITE_URL="https://demo.icpfnetengineering.com"

   ADMIN_EMAIL="<demo admin email>"
   ADMIN_PASSWORD="<demo admin password>"

   # Stop the demo from emailing real people: delete the SMTP_* lines
   ```
   Check with `grep -n MASTER_DB /opt/icp-staging/.env`: it should print nothing.

5. **Nginx:**
   ```bash
   # Chained: a failed copy must not leave a dangling link that breaks every later nginx reload.
   install -m 644 /opt/icp-staging/repo/deploy/nginx/icp-staging.conf /etc/nginx/sites-available/icp-staging \
     && ln -s /etc/nginx/sites-available/icp-staging /etc/nginx/sites-enabled/icp-staging \
     && nginx -t && systemctl reload nginx
   ```
   (Nginx shows 404s until the first deploy below creates `/opt/icp-staging/current`.)

6. **Bucket CORS:** in the DigitalOcean Space settings, add
   `https://demo.icpfnetengineering.com` as an allowed origin (PUT and GET), like the
   production origin. Without it, browser uploads fail.

## Deploy or update the demo (as the deploy user)

Push the branch to GitHub first, then:

```bash
sudo -u deploy -H bash -c 'cd /opt/icp-staging/repo && git fetch origin && git checkout --force origin/feat/element-stage-records \
  && bash scripts/deploy-staging.sh feat/element-stage-records'
```

Avoid running it while a production deploy is in progress: both build on the same
2 GB droplet.

**Demo data** (first time only):

```bash
cd /opt/icp-staging/current/apps/server
sudo -u deploy -H pnpm run seed:admin
sudo -u deploy -H pnpm exec tsx src/scripts/seedSample.ts
```

The sample accounts use the password `password123`. Change them, or don't give them
out, before sharing the link.

## Teardown

```bash
sudo -u deploy -H pm2 delete icp-staging && sudo -u deploy -H pm2 save
rm /etc/nginx/sites-enabled/icp-staging /etc/nginx/sites-available/icp-staging && nginx -t && systemctl reload nginx
rm -rf /opt/icp-staging
```
```sql
DROP DATABASE icp_staging;
DROP ROLE icp_staging;
```
Then, in the Space, delete the `staging/` folder only (not `production/`), remove the
demo CORS origin and the `demo` DNS record.
