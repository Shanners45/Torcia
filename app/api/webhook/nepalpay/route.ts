import { NextRequest, NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { settleOrderPayment } from "@/lib/payments/settle"
import { notifyCustomer } from "@/lib/payments/notify"
import { rateLimit, clientIp, tooManyRequests } from "@/lib/security/rate-limit"

export const runtime = "nodejs"

/**
 * NepalPay payment notification.
 *
 * The request body is NOT trusted: anyone can POST here. It is only used to find which order to
 * check. The payment is then confirmed with NepalPay itself (via the payment proxy, using the
 * store's own credentials) before the order is marked paid. No amount-only matching.
 */
export async function POST(req: NextRequest) {
  const rl = await rateLimit("nepalpay-webhook", clientIp(req), 60, 60)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  try {
    const payload = await req.json().catch(() => null)
    const traceId = String(payload?.validationTraceId || payload?.nqrTxnId || "").trim()
    if (!traceId || traceId.length > 100) return NextResponse.json({ received: true, ignored: true })

    const { data: order } = await supabaseAdmin.from("orders").select("id, status")
      .eq("qr_validation_trace_id", traceId).eq("payment_method", "nepalpay").maybeSingle()
    if (!order || order.status !== "pending_payment") return NextResponse.json({ received: true })

    const result = await settleOrderPayment(order.id, { notify: notifyCustomer, actor: "webhook" })
    return NextResponse.json({ received: true, verified: result === "paid" })
  } catch (err: any) {
    console.error("[NEPALPAY WEBHOOK] Error:", err?.message)
    return NextResponse.json({ error: "Internal error" }, { status: 500 })
  }
}
