import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { audit } from "@/lib/security/audit"
import { sendToConversation } from "@/lib/channels/send"
import { createOrderPayment, PaymentSetupError, qrCaption } from "@/lib/payments/order-payment"

export const runtime = "nodejs"

const Body = z.object({
  conversation_id: z.string().uuid(),
  amount: z.coerce.number().int("Amount must be a whole number").positive().max(100_000_000),
  remarks: z.string().trim().max(60).optional().default(""),
})

/** Sends a payment QR (automatic Fonepay/NepalPay, or the store's own QR) from the inbox, on any channel. */
export async function POST(req: NextRequest) {
  try {
    const session = await getMerchantSession()
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    if (session.role === "order_manager") return NextResponse.json({ error: "Order managers can't send payment requests." }, { status: 403 })

    const rl = await rateLimit("send-qr", session.user.id, 10, 60)
    if (!rl.ok) return tooManyRequests(rl.resetInSec)

    const parsed = Body.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors).flat()[0] || "Invalid request"
      return NextResponse.json({ error: msg }, { status: 400 })
    }
    const { conversation_id, amount, remarks } = parsed.data

    const { data: conversation } = await supabaseAdmin
      .from("conversations")
      .select("id, merchant_id, platform, contact_id, contact:contacts(name, phone, address)")
      .eq("id", conversation_id)
      .eq("merchant_id", session.merchantId)
      .maybeSingle()
    if (!conversation) return NextResponse.json({ error: "Conversation not found" }, { status: 404 })

    const contact = (Array.isArray(conversation.contact) ? conversation.contact[0] : conversation.contact) as any
    const customerPhone: string = contact?.phone || ""
    let payment: Awaited<ReturnType<typeof createOrderPayment>>
    try {
      payment = await createOrderPayment({
        merchantId: session.merchantId, amount, conversationId: conversation.id, contactId: conversation.contact_id,
        customer: { name: contact?.name, phone: customerPhone, address: contact?.address },
        items: [{ name: remarks || "Custom order", quantity: 1, price: amount }],
        notes: `Payment QR sent manually from the inbox.${remarks ? ` Remarks: ${remarks}` : ""}`,
      })
    } catch (e) {
      if (e instanceof PaymentSetupError) return NextResponse.json({ error: e.message }, { status: e.code === "limit" ? 402 : e.code === "suspended" || e.code === "restricted" ? 403 : e.code === "rate_limited" ? 429 : e.code === "no_provider" ? 400 : 502 })
      throw e
    }

    const caption = payment.method === "static_qr" ? `${payment.caption}${remarks ? `
For: ${remarks}` : ""}` : qrCaption(payment.method, amount, payment.orderId, remarks)
    const sent = await sendToConversation({ conversationId: conversation_id, text: caption, image: { bytes: payment.image, mime: payment.mime }, fromHuman: true, senderId: session.user.id })
    if (!sent.ok) {
      return NextResponse.json({ error: `Order created, but the QR wasn't delivered: ${sent.error}`, order_id: payment.orderId }, { status: 502 })
    }
    const { data: msg } = await supabaseAdmin.from("messages").select("*").eq("conversation_id", conversation_id)
      .order("created_at", { ascending: false }).limit(1).maybeSingle()

    await audit({ merchantId: session.merchantId, actorId: session.user.id, action: "payment.qr_sent", req, details: { orderId: payment.orderId, amount, method: payment.method } })
    return NextResponse.json({ success: true, message: msg, order_id: payment.orderId, method: payment.method })
  } catch (error: any) {
    console.error("Send QR error:", error?.message)
    return NextResponse.json({ error: "Something went wrong sending the QR." }, { status: 500 })
  }
}
