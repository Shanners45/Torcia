// Confirms an order's QR payment with the bank. Shared by the BullMQ worker, the NepalPay webhook,
// the Fonepay realtime callback and the "Check payment" button. Relative imports only (workers).
import { supabaseAdmin } from "../supabase/admin"
import { customerMessageFor } from "../orders/status"
import { getProviderCreds, verifyPaymentQr, PROVIDER_LABEL, type PaymentProvider } from "./providers"

export type SettleOrderResult = "paid" | "pending" | "review" | "expired" | "skipped" | "error"

/**
 * - Only an order still in `pending_payment` can become `paid` (a cancelled/expired order is never resurrected).
 * - The bank must show this QR's own trace/bill ID with at least the order amount.
 * - Ambiguous bank rows are flagged for the merchant and the chat is handed to a human.
 * `notify` sends the customer's WhatsApp confirmation (the caller picks the sender).
 */
export async function settleOrderPayment(
  orderId: string,
  opts: { notify?: (merchantId: string, phone: string, conversationId: string | null, text: string) => Promise<boolean>; actor?: "system" | "webhook" | "user"; actorId?: string | null } = {},
): Promise<SettleOrderResult> {
  const { data: order } = await supabaseAdmin
    .from("orders")
    .select("id, merchant_id, status, amount, customer_name, customer_phone, conversation_id, payment_method, qr_validation_trace_id, created_at, notes, platform")
    .eq("id", orderId)
    .maybeSingle()
  if (!order) return "skipped"
  if (order.status !== "pending_payment") return order.status === "paid" ? "paid" : "skipped"
  const provider = (order.payment_method || "nepalpay") as PaymentProvider
  if (!["nepalpay", "fonepay"].includes(provider) || !order.qr_validation_trace_id) return "skipped"

  const creds = await getProviderCreds(order.merchant_id, provider)
  if (!creds) return "error"

  const outcome = await verifyPaymentQr(creds, { traceId: order.qr_validation_trace_id, amount: Number(order.amount), createdAt: order.created_at })

  if (outcome.status === "paid") {
    const now = new Date().toISOString()
    const { data: updated } = await supabaseAdmin
      .from("orders")
      .update({
        status: "paid", payment_status: "completed", payment_verified_at: now, paid_at: now, updated_at: now,
        notes: `${order.notes ? order.notes + "\n" : ""}Payment confirmed with ${PROVIDER_LABEL[provider]}. Bank txn: ${outcome.txnId}`,
      })
      .eq("id", order.id)
      .eq("status", "pending_payment")
      .select("id")
      .maybeSingle()
    if (!updated) return "skipped" // someone else settled it first

    let notified = false
    if (opts.notify && order.platform === "whatsapp" && order.customer_phone) {
      const text = customerMessageFor("paid", order)
      if (text) notified = await opts.notify(order.merchant_id, order.customer_phone, order.conversation_id, text).catch(() => false)
    }
    await supabaseAdmin.from("order_events").insert({
      order_id: order.id, merchant_id: order.merchant_id, from_status: "pending_payment", to_status: "paid",
      actor_type: opts.actor || "system", actor_id: opts.actorId ?? null, note: `${PROVIDER_LABEL[provider]} txn ${outcome.txnId}`, customer_notified: notified,
    }).then(() => {}, () => {})
    return "paid"
  }

  if (outcome.status === "review") {
    const flag = `Payment needs review (${PROVIDER_LABEL[provider]}): ${outcome.reason}`
    if (!String(order.notes || "").includes(flag)) {
      await supabaseAdmin.from("orders").update({ notes: `${order.notes ? order.notes + "\n" : ""}${flag}` }).eq("id", order.id)
      if (order.conversation_id) await supabaseAdmin.from("conversations").update({ status: "escalated" }).eq("id", order.conversation_id)
    }
    return "review"
  }

  return outcome.status === "error" ? "error" : "pending"
}

/** Marks an unpaid order expired once its QR window (plus grace) is over. */
export async function expireOrderPayment(orderId: string, notify?: (merchantId: string, phone: string, conversationId: string | null, text: string) => Promise<boolean>) {
  const { data: expired } = await supabaseAdmin
    .from("orders")
    .update({ status: "expired", payment_status: "expired", updated_at: new Date().toISOString() })
    .eq("id", orderId)
    .eq("status", "pending_payment")
    .select("id, merchant_id, customer_phone, conversation_id, platform")
    .maybeSingle()
  if (!expired) return false
  let sent = false
  const text = customerMessageFor("expired", { id: orderId })
  if (notify && text && expired.platform === "whatsapp" && expired.customer_phone) sent = await notify(expired.merchant_id, expired.customer_phone, expired.conversation_id, text).catch(() => false)
  await supabaseAdmin.from("order_events").insert({
    order_id: orderId, merchant_id: expired.merchant_id, from_status: "pending_payment", to_status: "expired",
    actor_type: "system", note: "QR not paid in time", customer_notified: sent,
  }).then(() => {}, () => {})
  return true
}
