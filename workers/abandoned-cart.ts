import { Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { supabaseAdmin } from '../lib/supabase/admin';
import { sendOrderMessage } from './send-message';
import { formatMoney } from '../lib/locale';

const connection = new IORedis(process.env.REDIS_URL as string, {
  maxRetriesPerRequest: null,
});

/**
 * Runs some time after a QR was sent. By then the 5-minute QR has normally expired, so an
 * unpaid order is "expired" (or still "pending_payment" if verification lagged). Either way,
 * one friendly reminder is sent, offering a fresh QR.
 */
export const abandonedCartWorker = new Worker('abandoned-cart', async (job: Job) => {
  const { orderId, merchantId, customerPhone, conversationId } = job.data;

  const { data: order } = await supabaseAdmin
    .from('orders')
    .select('status, abandoned_cart_notified, amount, currency')
    .eq('id', orderId)
    .maybeSingle();

  if (!order || order.abandoned_cart_notified || !['pending_payment', 'expired'].includes(order.status)) {
    return { skipped: true };
  }

  // Claim the reminder first so concurrent runs never double-message the customer.
  const { data: claimed } = await supabaseAdmin
    .from('orders')
    .update({ abandoned_cart_notified: true })
    .eq('id', orderId)
    .eq('abandoned_cart_notified', false)
    .select('id')
    .maybeSingle();
  if (!claimed) return { skipped: true };

  const amount = order.amount ? ` of ${formatMoney(order.amount, order.currency || 'NPR')}` : '';
  const text = `Hi! Your order${amount} is still waiting for payment. Would you like a fresh payment QR? Just reply "yes" and we'll send one. 😊`;
  const sent = await sendOrderMessage(merchantId, customerPhone, conversationId, text);
  console.log(`[BULLMQ] Abandoned-cart reminder for order ${String(orderId).substring(0, 8)}: ${sent ? 'sent' : 'not delivered'}`);
  return { sent };
}, { connection });
