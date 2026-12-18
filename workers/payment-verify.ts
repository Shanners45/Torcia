import { Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { settleOrderPayment, expireOrderPayment } from '../lib/payments/settle';
import { sendOrderMessage } from './send-message';

const connection = new IORedis(process.env.REDIS_URL as string, {
  maxRetriesPerRequest: null,
});

const MAX_ATTEMPTS = 20; // 20 × 15s ≈ 5 minutes, matching the QR's validity

/**
 * Polls the bank (NepalPay or Fonepay, whichever issued the QR) until the order is paid or the QR
 * expires. Credentials are read from the database on each run, never from the job payload.
 */
export const paymentWorker = new Worker('payment-verification', async (job: Job) => {
  const { orderId } = job.data;
  const attempt = job.attemptsMade + 1;
  console.log(`[BULLMQ] Payment check ${attempt}/${MAX_ATTEMPTS} for order ${String(orderId).substring(0, 8)}`);

  const result = await settleOrderPayment(orderId, { notify: sendOrderMessage, actor: 'system' });
  if (result === 'paid' || result === 'skipped' || result === 'review') return { result };

  if (attempt >= MAX_ATTEMPTS) {
    const expired = await expireOrderPayment(orderId, sendOrderMessage);
    return { expired };
  }
  // Throwing makes BullMQ retry with the queue's fixed backoff.
  throw new Error(result === 'error' ? 'Payment provider error' : 'Payment not verified yet');
}, { connection });
