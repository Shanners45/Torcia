import { Queue } from 'bullmq';
import IORedis from 'ioredis';

// Background jobs (payment checks, cart reminders) need Redis via REDIS_URL.
// Without it, enqueueing is skipped with one warning, so a customer's order never hangs waiting
// for a queue that doesn't exist. Production must set REDIS_URL.
// Connect lazily: importing this module (e.g. during `next build`) must not open a connection.
let queues: { payment: Queue; abandonedCart: Queue } | null = null
let warned = false

function getQueues() {
  const url = process.env.REDIS_URL
  if (!url) {
    if (!warned) {
      warned = true
      console.warn('[queue] REDIS_URL is not set: background payment checks and cart reminders are off.')
    }
    return null
  }
  if (!queues) {
    const connection = new IORedis(url, { maxRetriesPerRequest: null })
    connection.on('error', () => {}) // reported where a job is added; don't crash or flood logs
    queues = {
      payment: new Queue('payment-verification', { connection }),
      abandonedCart: new Queue('abandoned-cart', { connection }),
    }
  }
  return queues
}

/** Adds a job, but never blocks the caller for more than 5 seconds. Returns false if it wasn't queued. */
async function addJob(queue: 'payment' | 'abandonedCart', name: string, data: object, opts: Parameters<Queue['add']>[2]) {
  const q = getQueues()
  if (!q) return false
  try {
    await Promise.race([
      q[queue].add(name, data, opts),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Redis did not respond in 5s')), 5000)),
    ])
    return true
  } catch (e: any) {
    console.error(`[queue] Could not queue ${name}:`, e?.message)
    return false
  }
}

// Job data never contains bank credentials: the worker loads them (encrypted) from the database.
export function enqueuePaymentVerification(data: { orderId: string, merchantId: string, customerPhone: string, conversationId: string | null }) {
  return addJob('payment', 'verify', data, {
    jobId: `verify-${data.orderId}`, // one verification job per order
    attempts: 20,
    backoff: { type: 'fixed', delay: 15000 },
    delay: 15000,
    removeOnComplete: 500,
    removeOnFail: 1000,
  })
}

export function enqueueAbandonedCartCheck(data: { orderId: string, merchantId: string, customerPhone: string, conversationId: string | null }) {
  // 1 hour in production; 5 minutes in development for testing.
  const delay = process.env.NODE_ENV === 'development' ? 5 * 60 * 1000 : 60 * 60 * 1000
  return addJob('abandonedCart', 'check', data, {
    jobId: `cart-${data.orderId}`,
    delay,
    removeOnComplete: 500,
    removeOnFail: 1000,
  })
}
