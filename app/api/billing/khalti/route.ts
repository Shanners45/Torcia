import { NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession, isAdminRole } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { audit } from "@/lib/security/audit"
import { KHALTI_LINK_MINUTES, khaltiConfigured, khaltiInitiate, newSubscriptionReference, prepareCharge, recordPayment } from "@/lib/billing"
import { MIN_ONLINE_PAYMENT_NPR } from "@/lib/fees"

const Body = z.object({
  kind: z.enum(["plan", "fees"]).default("plan"),
  tierId: z.string().uuid().optional(),
  months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]).default(1),
})

const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "")

/** Starts a Khalti payment for a plan (plus any unpaid payment fees) or for the fees alone. */
export async function POST(request: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Please sign in again." }, { status: 401 })
  if (!isAdminRole(session.role)) return NextResponse.json({ error: "Only the store owner or an admin can pay for the plan." }, { status: 403 })

  const rl = await rateLimit("billing-khalti", session.merchantId, 5, 300)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  if (!khaltiConfigured()) {
    return NextResponse.json({ error: "Khalti payments aren't set up yet. Please contact Torcia support to upgrade." }, { status: 503 })
  }

  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success || (parsed.data.kind === "plan" && !parsed.data.tierId)) return NextResponse.json({ error: "Invalid plan selection." }, { status: 400 })

  const charge = await prepareCharge(session.merchantId, parsed.data)
  if ("error" in charge) return NextResponse.json({ error: charge.error }, { status: charge.status })
  if (charge.total < MIN_ONLINE_PAYMENT_NPR) return NextResponse.json({ error: `Khalti can't take payments under Rs. ${MIN_ONLINE_PAYMENT_NPR}.` }, { status: 400 })

  const { data: m } = await supabaseAdmin.from("merchants").select("business_name, email, phone").eq("id", session.merchantId).maybeSingle()
  const reference = newSubscriptionReference()
  const site = siteUrl()
  const toPaisa = (n: number) => Math.round(n * 100)
  const planPaisa = toPaisa(charge.planAmount)
  const totalPaisa = toPaisa(charge.total)

  const started = await khaltiInitiate({
    reference,
    name: charge.label,
    amountPaisa: totalPaisa,
    returnUrl: `${site}/api/billing/khalti/return`,
    websiteUrl: site,
    customer: { name: m?.business_name, email: m?.email || session.user.email, phone: m?.phone },
    // Khalti requires the breakdown to add up to the amount exactly.
    breakdown: [
      { label: charge.kind === "plan" ? `${charge.tier.display_name} plan` : "Plan", amount: planPaisa },
      { label: "Payment fees", amount: totalPaisa - planPaisa },
    ],
  })
  if (!started) return NextResponse.json({ error: "Khalti couldn't start the payment right now. Please try again in a minute." }, { status: 502 })

  const expiresAt = started.expiresAt && !Number.isNaN(Date.parse(started.expiresAt))
    ? new Date(started.expiresAt).toISOString()
    : new Date(Date.now() + KHALTI_LINK_MINUTES * 60_000).toISOString()
  const rec = await recordPayment({ merchantId: session.merchantId, userId: session.user.id, charge, provider: "khalti", reference, traceId: started.pidx, expiresAt })
  if ("error" in rec) return NextResponse.json({ error: rec.error }, { status: 500 })

  await audit({
    merchantId: session.merchantId, actorId: session.user.id, action: "subscription.checkout_started", req: request,
    details: { reference, provider: "khalti", kind: charge.kind, tier: charge.tier.name, months: charge.months, plan: charge.planAmount, fees: charge.feeAmount },
  })

  return NextResponse.json({ paymentId: rec.id, reference, amount: charge.total, paymentUrl: started.paymentUrl })
}
