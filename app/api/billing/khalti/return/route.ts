import { NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { clientIp, rateLimit } from "@/lib/security/rate-limit"
import { settleSubscriptionPayment } from "@/lib/billing"

/**
 * Khalti sends the customer back here after paying. The query string is only a hint: the payment
 * is confirmed with Khalti's lookup API before anything is activated.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const back = (status: string, ref?: string) =>
    NextResponse.redirect(new URL(`/dashboard/billing?payment=${status}${ref ? `&ref=${encodeURIComponent(ref)}` : ""}`, process.env.NEXT_PUBLIC_SITE_URL || url.origin), 303)

  const pidx = (url.searchParams.get("pidx") || "").slice(0, 64)
  const reference = (url.searchParams.get("purchase_order_id") || "").slice(0, 64)
  if (!pidx || !reference) return back("failed")

  const rl = await rateLimit("khalti-return", clientIp(request), 20, 60)
  if (!rl.ok) return back("pending", reference)

  const { data: p } = await supabaseAdmin
    .from("subscription_payments")
    .select("id, status")
    .eq("reference", reference)
    .eq("provider", "khalti")
    .eq("validation_trace_id", pidx)
    .maybeSingle()
  if (!p) return back("failed")
  if (p.status === "paid") return back("paid", reference)

  const status = await settleSubscriptionPayment(reference)
  return back(status === "paid" ? "paid" : status === "expired" || status === "failed" ? status : "pending", reference)
}
