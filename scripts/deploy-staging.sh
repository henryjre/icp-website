#!/usr/bin/env bash
# Builds a branch into the throwaway demo server. Run on the droplet as the deploy user:
#   bash /opt/icp-staging/repo/scripts/deploy-staging.sh feat/element-stage-records
# Never touches /opt/icp-website, the production PM2 app, or the production database (checked below).
set -Eeuo pipefail
umask 027

STAGING_ROOT="${STAGING_ROOT:-/opt/icp-staging}"
PROD_ENV="${PROD_ENV:-/opt/icp-website/shared/.env}"
BRANCH="${1:?Usage: deploy-staging.sh BRANCH}"
REPO_DIR="$STAGING_ROOT/repo"
RELEASES_DIR="$STAGING_ROOT/releases"
CURRENT_LINK="$STAGING_ROOT/current"
STAGING_ENV="$STAGING_ROOT/.env"
PORT=4100

[[ -d "$REPO_DIR/.git" ]] || { echo "Missing staging checkout: $REPO_DIR (see deploy/staging.md)" >&2; exit 2; }
[[ -f "$STAGING_ENV" ]] || { echo "Missing staging environment: $STAGING_ENV" >&2; exit 2; }
[[ -f "$PROD_ENV" ]] || { echo "Missing production environment to compare against: $PROD_ENV" >&2; exit 2; }

exec 9>"$STAGING_ROOT/.deploy.lock"
flock -n 9 || { echo "Another staging deployment is active." >&2; exit 1; }

git -C "$REPO_DIR" fetch --prune origin "$BRANCH"
COMMIT_SHA="$(git -C "$REPO_DIR" rev-parse FETCH_HEAD)"
RELEASE_DIR="$RELEASES_DIR/$(date -u +%Y%m%dT%H%M%SZ)-${COMMIT_SHA:0:7}"
mkdir -p "$RELEASES_DIR" "$RELEASE_DIR"
trap '[[ -f "$RELEASE_DIR/.ok" ]] || rm -rf "$RELEASE_DIR"' EXIT

echo "--- Building $BRANCH ($COMMIT_SHA) ---"
git -C "$REPO_DIR" archive --format=tar "$COMMIT_SHA" | tar -xf - -C "$RELEASE_DIR"
ln -s "$STAGING_ENV" "$RELEASE_DIR/.env"
ln -s "$STAGING_ENV" "$RELEASE_DIR/apps/web/.env"
pnpm --dir "$RELEASE_DIR" install --frozen-lockfile
pnpm --dir "$RELEASE_DIR" --filter @icp/server run prisma:generate
pnpm --dir "$RELEASE_DIR" --filter @icp/server run build
pnpm --dir "$RELEASE_DIR" --filter @icp/web run build

echo "--- Checking the staging environment is isolated from production ---"
# Resolves the database the same way the server does (exported vars win over .env), then compares with production.
(
  cd "$RELEASE_DIR/apps/server"
  STAGING_ENV="$STAGING_ENV" PROD_ENV="$PROD_ENV" node --input-type=module -e '
    import fs from "node:fs";
    import dotenv from "dotenv";
    import { resolveDatabaseUrl } from "./dist/config/database.js";
    dotenv.config({ path: process.env.STAGING_ENV });
    const prod = dotenv.parse(fs.readFileSync(process.env.PROD_ENV));
    const target = (url) => { const u = new URL(url); return `${u.hostname}:${u.port || 5432}${u.pathname}`; };
    const fail = (msg) => { console.error(`REFUSING TO DEPLOY: ${msg}`); process.exit(1); };
    if (target(resolveDatabaseUrl(process.env)) === target(resolveDatabaseUrl(prod))) fail("staging points at the production database");
    if (!process.env.S3_ROOT || process.env.S3_ROOT === "production") fail("S3_ROOT must be set to a non-production prefix, e.g. staging");
    for (const k of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"]) if (process.env[k] === prod[k]) fail(`${k} is the same as production`);
    console.log(`Staging database: ${target(resolveDatabaseUrl(process.env))}, S3 prefix: ${process.env.S3_ROOT}/`);
  '
)

# umask 027 makes new folders 750; nginx (www-data) must traverse down to the built site.
chmod 755 "$RELEASES_DIR" "$RELEASE_DIR" "$RELEASE_DIR/apps" "$RELEASE_DIR/apps/web"
find "$RELEASE_DIR/apps/web/dist" -type d -exec chmod 755 {} +
find "$RELEASE_DIR/apps/web/dist" -type f -exec chmod 644 {} +

echo "--- Applying migrations to the staging database ---"
pnpm --dir "$RELEASE_DIR" --filter @icp/server run prisma:setup:prod

echo "--- Activating ---"
ln -sfn "$RELEASE_DIR" "$CURRENT_LINK.new" && mv -Tf "$CURRENT_LINK.new" "$CURRENT_LINK"
pm2 startOrReload "$CURRENT_LINK/deploy/staging/ecosystem.staging.config.cjs" --update-env
for _ in $(seq 1 30); do
  curl --fail --silent --max-time 2 "http://127.0.0.1:$PORT/health/ready" >/dev/null && break
  sleep 1
done
curl --fail --silent --show-error --max-time 2 "http://127.0.0.1:$PORT/health/ready" >/dev/null || {
  pm2 logs icp-staging --lines 80 --nostream >&2 || true
  echo "Staging server failed its readiness check" >&2
  exit 1
}
touch "$RELEASE_DIR/.ok"
pm2 save

# Keep only the two newest builds; disk on the droplet is shared with production.
ls -1dt "$RELEASES_DIR"/*/ | tail -n +3 | xargs -r rm -rf
echo "Staging is live with $BRANCH ($COMMIT_SHA)."
