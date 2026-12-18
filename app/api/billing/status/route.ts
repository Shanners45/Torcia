import { NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit } from "@/lib/security/rate-limit"
import { settleSubscriptionPayment } from "@/lib/billing"

/** Polled by the checkout dialog. Checks the bank at most every 5 seconds per payment. */
export async function GET(request: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const reference = new URL(request.url).searchParams.get("reference") || ""
  const { data: p } = await supabaseAdmin
    .from("subscription_payments")
    .select("id, status, expires_at")
    .eq("reference", reference)
    .eq("merchant_id", session.merchantId)
    .maybeSingle()
  if (!p) return NextResponse.json({ error: "Payment not found" }, { status: 404 })

  if (p.status === "paid" || p.status === "failed") return NextResponse.json({ status: p.status })

  const throttle = await rateLimit("billing-verify", p.id, 1, 5)
  if (!throttle.ok) return NextResponse.json({ status: p.status })

  const status = await settleSubscriptionPayment(reference)
  return NextResponse.json({ status: status === "error" || status === "not_found" ? p.status : status })
}
