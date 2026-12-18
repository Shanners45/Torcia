import { NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { audit } from "@/lib/security/audit"
import { MANUAL_PAYMENT_METHODS } from "@/lib/kyc"
import { notifyConversation } from "@/lib/whatsapp"
import {
  ORDER_STATUSES, STATUS_TIMESTAMP, canTransition, customerMessageFor, normalizeOrderStatus, type OrderStatus,
} from "@/lib/orders/status"

const Body = z.object({
  status: z.enum(ORDER_STATUSES as [OrderStatus, ...OrderStatus[]]),
  notifyCustomer: z.boolean().default(true),
  courierName: z.string().trim().max(80).optional(),
  trackingNumber: z.string().trim().max(80).optional(),
  reason: z.string().trim().max(300).optional(),
  note: z.string().trim().max(500).optional(),
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid order id" }, { status: 400 })

  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const rl = await rateLimit("order-status", session.user.id, 60, 60)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid request", details: parsed.error.flatten().fieldErrors }, { status: 400 })
  const body = parsed.data

  // Refunds move money: owners/admins only.
  if (body.status === "refunded" && session.role === "order_manager") {
    return NextResponse.json({ error: "Only store admins can mark orders as refunded." }, { status: 403 })
  }
  if (body.status === "cancelled" && !body.reason) {
    return NextResponse.json({ error: "Please give a reason for cancelling." }, { status: 400 })
  }

  const { data: order } = await supabaseAdmin
    .from("orders")
    .select("*")
    .eq("id", id)
    .eq("merchant_id", session.merchantId)
    .maybeSingle()
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 })

  const from = normalizeOrderStatus(order.status)

  // Marking an unpaid order as paid by hand: only for payments a person checks (static QR, cash,
  // bank transfer), and only by owners/admins. Automatic Fonepay/NepalPay orders are confirmed by
  // the bank ("Check payment with bank"), never by a click, so a screenshot can't be faked into revenue.
  if (from === "pending_payment" && body.status === "paid") {
    const method = String(order.payment_method || "")
    if (method && !MANUAL_PAYMENT_METHODS.includes(method)) {
      return NextResponse.json({ error: "This order was paid by automatic QR. Use \"Check payment with bank\"; it can't be marked paid by hand." }, { status: 409 })
    }
    if (session.role === "order_manager") {
      return NextResponse.json({ error: "Only the store owner or an admin can confirm payments." }, { status: 403 })
    }
  }
  if (from === body.status) return NextResponse.json({ order, unchanged: true })
  if (!canTransition(from, body.status)) {
    return NextResponse.json({ error: `An order that is "${from.replace("_", " ")}" can't be moved to "${body.status.replace("_", " ")}".` }, { status: 409 })
  }

  const now = new Date().toISOString()
  const update: Record<string, unknown> = { status: body.status, updated_at: now }
  const tsCol = STATUS_TIMESTAMP[body.status]
  if (tsCol) update[tsCol] = now
  if (body.status === "paid") {
    update.payment_status = "completed"
    update.payment_verified_at = now
  }
  if (body.status === "refunded") update.payment_status = "refunded"
  if (body.status === "shipped") {
    if (body.courierName) update.courier_name = body.courierName
    if (body.trackingNumber) update.tracking_number = body.trackingNumber
  }
  if (body.status === "cancelled") update.cancel_reason = body.reason

  // Optimistic concurrency: only update if nobody else changed the status meanwhile.
  let { data: updated, error } = await supabaseAdmin
    .from("orders").update(update).eq("id", id).eq("status", order.status).select().maybeSingle()

  if (error && /column .* does not exist|schema cache/i.test(error.message)) {
    // Migration not applied yet: fall back to the columns that always exist.
    const minimal: Record<string, unknown> = { status: body.status }
    if ("payment_status" in update) minimal.payment_status = update.payment_status
    ;({ data: updated, error } = await supabaseAdmin
      .from("orders").update(minimal).eq("id", id).eq("status", order.status).select().maybeSingle())
  }
  if (error) {
    console.error("[ORDER STATUS] update failed:", error.message)
    return NextResponse.json({ error: "Couldn't update the order. Please try again." }, { status: 500 })
  }
  if (!updated) return NextResponse.json({ error: "This order was just changed by someone else. Refresh and try again." }, { status: 409 })

  let customerNotified = false
  let notifyError: string | undefined
  if (body.notifyCustomer && (order.conversation_id || order.platform === "whatsapp")) {
    const { data: merchant } = await supabaseAdmin.from("merchants").select("business_name").eq("id", session.merchantId).maybeSingle()
    const text = customerMessageFor(body.status, { ...order, ...update } as any, merchant?.business_name || "our store")
    if (text) {
      const sent = await notifyConversation({
        merchantId: session.merchantId,
        conversationId: order.conversation_id,
        contactId: order.contact_id,
        phone: order.customer_phone,
        text,
      })
      customerNotified = sent.ok
      if (!sent.ok) notifyError = sent.error
    }
  }

  await supabaseAdmin.from("order_events").insert({
    order_id: id,
    merchant_id: session.merchantId,
    from_status: from,
    to_status: body.status,
    actor_id: session.user.id,
    actor_type: "user",
    note: body.reason || body.note || null,
    customer_notified: customerNotified,
  }).then(({ error: e }) => e && console.warn("[ORDER STATUS] order_events not recorded:", e.message))

  await audit({
    merchantId: session.merchantId, actorId: session.user.id, action: "order.status_changed", req: request,
    details: { orderId: id, from, to: body.status, customerNotified, ...(body.status === "paid" && from === "pending_payment" ? { manual_payment_confirmation: true, method: order.payment_method } : {}) },
  })

  return NextResponse.json({ order: updated, customerNotified, notifyError })
}
