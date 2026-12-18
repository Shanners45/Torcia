import { NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { settleOrderPayment } from "@/lib/payments/settle"
import { notifyCustomer } from "@/lib/payments/notify"

export const runtime = "nodejs"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** "Check payment now": asks the bank about this order's QR. It never marks paid without the bank. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid order id" }, { status: 400 })
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const rl = await rateLimit("verify-payment", session.user.id, 12, 60)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const { data: order } = await supabaseAdmin.from("orders").select("id, status").eq("id", id).eq("merchant_id", session.merchantId).maybeSingle()
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 })
  if (order.status !== "pending_payment") return NextResponse.json({ result: order.status === "paid" ? "paid" : "skipped" })

  const result = await settleOrderPayment(id, { notify: notifyCustomer, actor: "user", actorId: session.user.id })
  const message = {
    paid: "Payment confirmed by the bank. The order is now paid.",
    pending: "No payment found for this QR yet.",
    review: "A possible payment needs your review. See the order notes.",
    error: "Couldn't reach the payment provider. Try again shortly.",
    skipped: "This order can't be checked.",
    expired: "This QR has expired.",
  }[result]
  return NextResponse.json({ result, message })
}
