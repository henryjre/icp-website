import { generateInvoiceForMonth } from "./invoiceGeneration.js";

const HOUR_MS = 60 * 60 * 1000;

/**
 * True iff this process should run billing-related scheduled jobs.
 *
 * In PM2 cluster mode, `NODE_APP_INSTANCE` is set to the per-instance index
 * ("0", "1", ...). We only want one worker to run the cron, so we designate
 * instance "0". When the var is unset (e.g. local dev outside PM2), this
 * still returns true so the job runs.
 */
export function shouldRunOnThisWorker(): boolean {
  const instance = process.env.NODE_APP_INSTANCE;
  return instance === undefined || instance === "0";
}

/**
 * Schedules monthly invoice generation. Only does anything when
 * `shouldRunOnThisWorker()` is true, so a single PM2 worker owns the job.
 *
 * Avoids a cron dependency for something this infrequent: checks hourly
 * whether today is the 1st of the month and (re)generates this month's
 * invoice. `generateInvoiceForMonth` is idempotent (Task 4), so firing more
 * than once on the 1st is harmless.
 */
export function startBillingCron(): void {
  if (!shouldRunOnThisWorker()) {
    return;
  }

  const tick = () => {
    const now = new Date();
    if (now.getDate() !== 1) {
      return;
    }

    void generateInvoiceForMonth(now.getFullYear(), now.getMonth() + 1).catch((error) => {
      console.error("Monthly invoice generation failed", error);
    });
  };

  const interval = setInterval(tick, HOUR_MS);
  interval.unref?.();
}
