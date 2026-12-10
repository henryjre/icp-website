import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { shouldRunOnThisWorker, startBillingCron } from "./modules/billing/cron.js";
import { backfillInvoicesSinceMarch2026 } from "./modules/billing/invoiceGeneration.js";
import { scheduleUploadSweep } from "./modules/stages/uploads.js";

const app = createApp();
let isShuttingDown = false;

const server = app.listen(env.PORT, async () => {
  console.log(`API server listening on http://localhost:${env.PORT}`);
  try {
    await prisma.$queryRaw`SELECT 1`;
    scheduleUploadSweep();
    if (typeof process.send === "function") {
      process.send("ready");
    }

    if (shouldRunOnThisWorker()) {
      try {
        await backfillInvoicesSinceMarch2026();
        startBillingCron();
      } catch (billingError) {
        // Billing startup (backfill/cron) depends on a seeded
        // SubscriptionConfig row, which does not exist on a fresh
        // production database until an admin sets it via the admin
        // dashboard's Subscription page. That must not prevent the core
        // site/API from booting — billing routes will simply 500 until a
        // SubscriptionConfig row exists, which is an acceptable degraded
        // state, but the whole server refusing to boot (or crash-looping)
        // is not.
        console.error(
          "Billing startup failed; billing features may be degraded until a SubscriptionConfig row is seeded via the admin dashboard",
          billingError,
        );
      }
    }
  } catch (error) {
    console.error("Database readiness check failed during startup", error);
    server.close(() => process.exit(1));
  }
});

async function shutdown(signal: NodeJS.Signals) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`${signal} received; finishing active requests`);
  const forceExit = setTimeout(() => {
    console.error("Graceful shutdown timed out");
    process.exit(1);
  }, 9_000);
  forceExit.unref();

  server.close(async (error) => {
    try {
      await prisma.$disconnect();
    } finally {
      clearTimeout(forceExit);
      if (error) {
        console.error("HTTP server shutdown failed", error);
        process.exit(1);
      }
      process.exit(0);
    }
  });

  server.closeIdleConnections?.();
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
