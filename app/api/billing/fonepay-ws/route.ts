import crypto from "crypto"
import { NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { settleOrderPayment } from "@/lib/payments/settle"
import { notifyCustomer } from "@/lib/payments/notify"

export const runtime = "nodejs"

/**
 * Called by the payment proxy when Fonepay's realtime socket reports activity on a merchant's
 * customer-order QR. The message itself is never trusted as
 * proof of payment: it only triggers a check of the bank's settlement report.
 */
export async function POST(request: Request) {
  const secret = process.env.INTERNAL_API_SECRET || ""
  const provided = request.headers.get("x-internal-secret") || ""
  const a = Buffer.from(provided)
  const b = Buffer.from(secret)
  if (!secret || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const body = await request.json().catch(() => null)
  const reference = String(body?.transactionId || "").slice(0, 40)
  const traceId = String(body?.validationTraceId || "").slice(0, 40)

  // A merchant's customer order paid by Fonepay QR.
  const { data: order } = await supabaseAdmin.from("orders").select("id, status")
    .eq("payment_method", "fonepay").in("qr_validation_trace_id", [traceId, reference].filter(Boolean))
    .order("created_at", { ascending: false }).limit(1).maybeSingle()
  if (!order || order.status !== "pending_payment") return NextResponse.json({ ignored: true })

  // Fonepay's settlement report can lag the socket by a few seconds: retry briefly.
  let status = await settleOrderPayment(order.id, { notify: notifyCustomer, actor: "webhook" })
  for (let i = 0; i < 3 && status === "pending"; i++) {
    await new Promise((r) => setTimeout(r, 4000))
    status = await settleOrderPayment(order.id, { notify: notifyCustomer, actor: "webhook" })
  }
  return NextResponse.json({ status })
}
