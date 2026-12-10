import { generateDueInvoices } from "./invoiceGeneration.js";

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
 * Schedules yearly invoice generation on one PM2 worker. Checks hourly and
 * creates any invoice that is due and missing; generation is idempotent, so
 * repeat checks are harmless and a server that was down on April 30 still
 * invoices on its next check.
 */
export function startBillingCron(): void {
  if (!shouldRunOnThisWorker()) {
    return;
  }

  const tick = () => {
    void generateDueInvoices().catch((error) => {
      console.error("Yearly invoice generation failed", error);
    });
  };

  const interval = setInterval(tick, HOUR_MS);
  interval.unref?.();
}
