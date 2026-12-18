import { supabaseAdmin } from "./supabase/admin"

export type UsageMetric = 'ai_message' | 'qr_generated' | 'vision_analysis'

const RPC_METRIC: Record<UsageMetric, string> = {
  ai_message: 'ai_reply',
  qr_generated: 'auto_order',
  vision_analysis: 'vision',
}

/**
 * Counts one unit of a metered feature against the merchant's plan.
 * Returns false when the plan limit is reached (or the feature isn't in the plan).
 *
 * The check-and-increment is a single atomic database function (public.consume_usage) so
 * concurrent webhooks can't overshoot the limit, and counters reset each calendar month (NPT).
 */
export async function checkAndIncrementUsage(merchantId: string, metric: UsageMetric): Promise<boolean> {
  const { data, error } = await supabaseAdmin.rpc('consume_usage', { p_merchant_id: merchantId, p_metric: RPC_METRIC[metric] })
  if (error) {
    // Usually: migration 20261128_security_orders_billing.sql not applied yet. Don't block the
    // merchant's customers because metering is unavailable; log loudly instead.
    console.error(`[USAGE] consume_usage unavailable (${error.message}); allowing ${metric} for ${merchantId}`)
    return true
  }
  return data === true
}
