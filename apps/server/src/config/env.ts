import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";
import { resolveDatabaseUrl } from "./database.js";

const cwd = process.cwd();
dotenv.config();
dotenv.config({ path: path.resolve(cwd, "../../.env") });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1).optional(),
  MASTER_DB_HOST: z.string().min(1).optional(),
  MASTER_DB_PORT: z.coerce.number().int().positive().optional(),
  MASTER_DB_NAME: z.string().min(1).optional(),
  MASTER_DB_USER: z.string().min(1).optional(),
  MASTER_DB_PASSWORD: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  JWT_ACCESS_TTL: z.string().default("15m"),
  JWT_REFRESH_TTL: z.string().default("30d"),
  S3_ENDPOINT: z.string().url(),
  S3_REGION: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  S3_PUBLIC_BASE_URL: z.string().url(),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  // Overrides the production/development key prefix, e.g. "staging" for the demo server sharing the production Space.
  S3_ROOT: z.string().regex(/^[a-z0-9-]+$/).optional(),
  S3_PRESIGNED_EXPIRES_SECONDS: z.coerce.number().int().positive().default(900),
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),
  REGISTER_SMTP_FROM: z.string().min(1).optional(),
  INQUIRY_SMTP_FROM: z.string().min(1).optional(),
  CONTACT_EMAIL: z.string().min(1).optional(),
  PUBLIC_SITE_URL: z.string().url().optional(),
  VITE_PUBLIC_SITE_URL: z.string().url().optional(),
  SUPERADMIN_EMAIL: z.string().email(),
  SUPERADMIN_PASSWORD_HASH: z.string().min(1),
  SUPERADMIN_JWT_SECRET: z.string().min(1),
  // Flag file checked by both this server (killSwitch.ts) and nginx to block
  // all production traffic. MUST default to a path under
  // `/opt/icp-website/shared/`, which survives deploys, NOT a `releases/<n>/`
  // path, which a deploy would silently replace/orphan. Overridable for
  // local dev/test.
  MAINTENANCE_FLAG_PATH: z.string().min(1).default("/opt/icp-website/shared/maintenance.flag"),
  // DigitalOcean API access for the infra stats endpoint (Task 7). Spaces
  // storage usage reuses S3_BUCKET/S3_ENDPOINT/etc above since DO Spaces is
  // the same S3-compatible bucket already configured for object storage.
  DO_API_TOKEN: z.string().min(1),
  DO_DROPLET_ID: z.string().min(1),
  // HitPay payment gateway credentials (Task 3+). HITPAY_API_KEY is the
  // Business API Key used as the X-BUSINESS-API-KEY header when calling
  // HitPay's payment-requests API. HITPAY_WEBHOOK_SALT is the webhook salt
  // used to verify the HMAC signature on incoming HitPay webhook callbacks
  // (Task 4+). Both are per-environment: sandbox keys for dev/test, real
  // production keys for go-live — see hitpayConstants.ts for sandbox setup.
  HITPAY_API_KEY: z.string().min(1),
  HITPAY_WEBHOOK_SALT: z.string().min(1),
  // Base origin of the billing SPA (apps/billing), a SEPARATE host from
  // PUBLIC_SITE_URL/VITE_PUBLIC_SITE_URL (apps/web, the main marketing
  // site) — billing.icpfnetengineering.com in production, port 5174 in dev
  // (see apps/billing/vite.config.ts's strictPort). Used to build the
  // post-checkout redirect URL back to the billing app's /pay route; there
  // is no other source of truth for this origin, so it's required rather
  // than inventing a fallback onto the wrong app's URL.
  BILLING_APP_URL: z.string().url(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

let databaseUrl: string;
try {
  databaseUrl = resolveDatabaseUrl(parsed.data);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Invalid database configuration");
  process.exit(1);
}

process.env.DATABASE_URL = databaseUrl;

export const env = {
  ...parsed.data,
  DATABASE_URL: databaseUrl,
};
