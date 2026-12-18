import './load-env';
import type { Worker } from 'bullmq';

// The BullMQ workers need Redis. Without REDIS_URL they stay off (one clear message instead of
// endless connection errors); the hourly plan-expiry check below still runs.
let workers: Worker[] = [];

async function startQueueWorkers() {
  if (!process.env.REDIS_URL) {
    console.log('[BULLMQ] REDIS_URL is not set: payment checks and cart reminders are off. Add REDIS_URL to .env to turn them on.');
    return;
  }
  // Imported only now: these modules open their Redis connection on import.
  const { paymentWorker } = await import('./payment-verify');
  const { abandonedCartWorker } = await import('./abandoned-cart');
  workers = [paymentWorker, abandonedCartWorker];
  console.log('[BULLMQ] Starting background workers...');

  let lastError = 0;
  for (const w of workers) {
    // Log Redis trouble at most once a minute instead of on every retry.
    w.on('error', (err) => {
      if (Date.now() - lastError < 60_000) return;
      lastError = Date.now();
      console.error(`[BULLMQ] ${w.name}: ${err?.message || err}`);
    });
  }
  paymentWorker.on('completed', job => console.log(`[BULLMQ] Job ${job.id} completed successfully`));
  paymentWorker.on('failed', (job, err) => console.log(`[BULLMQ] Job ${job?.id} failed with ${err.message}`));
  abandonedCartWorker.on('completed', job => console.log(`[BULLMQ] Cart check ${job.id} completed`));
  abandonedCartWorker.on('failed', (job, err) => console.log(`[BULLMQ] Cart check ${job?.id} failed with ${err.message}`));
}
startQueueWorkers().catch((e) => console.error('[BULLMQ] Could not start workers:', e?.message));

// Hourly plan-expiry reminders. Calls the app's cron endpoint so the logic lives in one place
// (Railway/Render cron can call the same URL instead). Needs CRON_SECRET; no Redis required.
const SITE = (process.env.APP_INTERNAL_URL || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');
async function planExpiryTick() {
  const secret = process.env.CRON_SECRET;
  if (!secret) return;
  try {
    const res = await fetch(`${SITE}/api/cron/plan-expiry`, { method: 'POST', headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(60_000) });
    const data = await res.json().catch(() => ({}));
    if (data?.reminders || data?.expired) console.log(`[CRON] Plan expiry: ${data.reminders} reminder(s), ${data.expired} expiry notice(s)`);
  } catch (e: any) {
    console.error('[CRON] Plan expiry tick failed:', e?.message);
  }
}
setTimeout(planExpiryTick, 60_000);
const planExpiryTimer = setInterval(planExpiryTick, 60 * 60 * 1000);

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('[BULLMQ] Shutting down workers...');
  clearInterval(planExpiryTimer);
  await Promise.all(workers.map((w) => w.close()));
  process.exit(0);
});
