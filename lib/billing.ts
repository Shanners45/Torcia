import crypto from "crypto"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { sendEmail, receiptEmailHtml } from "@/lib/email"
import { MIN_ONLINE_PAYMENT_NPR, feePct } from "@/lib/fees"

// Torcia's plans and payment fees are paid with Khalti only.
export const isSubscriptionRef = (ref: unknown): ref is string => typeof ref === "string" && /^TS-\d{6}-[0-9A-F]{8}$/.test(ref)

export function newSubscriptionReference() {
  const d = new Date().toISOString()
  return `TS-${d.slice(2, 4)}${d.slice(5, 7)}${d.slice(8, 10)}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`
}

// ── Khalti (plan and fee payments) ───────────────────────────────────────────
// Docs: https://docs.khalti.com/khalti-epayment/  Only a lookup with status "Completed" counts as paid.
const KHALTI_BASE = () => (process.env.KHALTI_MODE === "live" ? "https://khalti.com/api/v2" : "https://dev.khalti.com/api/v2")
export const khaltiConfigured = () => !!process.env.KHALTI_SECRET_KEY?.trim()
export const KHALTI_LINK_MINUTES = 60

async function khalti<T>(path: string, body: unknown): Promise<{ ok: boolean; status: number; data: T & { detail?: string; error_key?: string } }> {
  try {
    const res = await fetch(`${KHALTI_BASE()}${path}`, {
      method: "POST",
      headers: { Authorization: `Key ${process.env.KHALTI_SECRET_KEY!.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    })
    const data = await res.json().catch(() => ({}))
    return { ok: res.ok, status: res.status, data }
  } catch (e: any) {
    console.error("[KHALTI] request failed:", path, e?.message)
    return { ok: false, status: 0, data: {} as any }
  }
}

/** Khalti rejects anything but a 10-digit Nepali mobile number, so others are left out. */
const nepaliMobile = (v?: string | null) => {
  const d = String(v || "").replace(/\D/g, "").replace(/^977/, "")
  return /^9\d{9}$/.test(d) ? d : undefined
}

export async function khaltiInitiate(input: {
  reference: string; name: string; amountPaisa: number; returnUrl: string; websiteUrl: string
  customer: { name?: string | null; email?: string | null; phone?: string | null }
  breakdown: { label: string; amount: number }[]
}) {
  const customer_info = Object.fromEntries(Object.entries({ name: input.customer.name, email: input.customer.email, phone: nepaliMobile(input.customer.phone) }).filter(([, v]) => v))
  const r = await khalti<{ pidx?: string; payment_url?: string; expires_at?: string }>("/epayment/initiate/", {
    return_url: input.returnUrl,
    website_url: input.websiteUrl,
    amount: input.amountPaisa,
    purchase_order_id: input.reference,
    purchase_order_name: input.name.slice(0, 100),
    ...(Object.keys(customer_info).length ? { customer_info } : {}),
    amount_breakdown: input.breakdown.filter((b) => b.amount > 0),
  })
  if (!r.ok || !r.data.pidx || !r.data.payment_url) {
    console.error("[KHALTI] initiate failed:", r.status, JSON.stringify(r.data).slice(0, 300))
    return null
  }
  return { pidx: r.data.pidx, paymentUrl: r.data.payment_url, expiresAt: r.data.expires_at || null }
}

export async function khaltiLookup(pidx: string) {
  const r = await khalti<{ pidx?: string; total_amount?: number; status?: string; transaction_id?: string | null; refunded?: boolean }>("/epayment/lookup/", { pidx })
  // Expired / canceled lookups come back as HTTP 400 with a status field.
  if (!r.data?.status) return null
  return { status: String(r.data.status), totalPaisa: Number(r.data.total_amount || 0), transactionId: r.data.transaction_id || null, refunded: !!r.data.refunded }
}

// ── Payment fees (see lib/fees.ts and migration 20261211000000) ────────────────
const missing = (e: { code?: string } | null | undefined) => e?.code === "42P01" || e?.code === "PGRST205" || e?.code === "42703"

/** Unsettled fees for a store, up to now. `ready` is false before the fees migration. */
export async function outstandingFees(merchantId: string) {
  const { data, error } = await supabaseAdmin.from("platform_fees").select("fee_npr, order_amount").eq("merchant_id", merchantId).is("payment_id", null).limit(20000)
  if (missing(error)) return { ready: false, fees: 0, volume: 0, count: 0 }
  const rows = data || []
  const fees = Math.round(rows.reduce((s, r) => s + Number(r.fee_npr || 0), 0) * 100) / 100
  return { ready: !error, fees, volume: rows.reduce((s, r) => s + Number(r.order_amount || 0), 0), count: rows.length }
}

/** Longer prepaid periods get a discount (applied server-side; the browser never sends a price). */
export const PERIOD_DISCOUNT: Record<number, number> = { 1: 0, 3: 0.05, 6: 0.1, 12: 0.15 }

export type Charge = {
  kind: "plan" | "fees"; tier: { id: string; name: string; display_name: string; price_npr: number }; months: number
  planAmount: number; feeAmount: number; total: number; feesThrough: string; label: string; feesReady: boolean
}

/**
 * What a store pays now: the plan (if buying one) plus every unsettled payment fee up to this moment.
 * A fees-only bill is for the store's current plan.
 */
export async function prepareCharge(merchantId: string, input: { kind: "plan" | "fees"; tierId?: string; months?: number }): Promise<Charge | { error: string; status: number }> {
  const months = input.kind === "plan" ? input.months || 1 : 0
  let tier: any
  if (input.kind === "plan") {
    const { data } = await supabaseAdmin.from("subscription_tiers").select("*").eq("id", input.tierId || "").maybeSingle()
    if (!data || !(Number(data.price_npr) > 0)) return { error: "That plan can't be purchased.", status: 400 }
    tier = data
  } else {
    const { data: m } = await supabaseAdmin.from("merchants").select("subscription_tier_id").eq("id", merchantId).maybeSingle()
    const { data } = await supabaseAdmin.from("subscription_tiers").select("*").eq("id", m?.subscription_tier_id || "").maybeSingle()
    tier = data || (await supabaseAdmin.from("subscription_tiers").select("*").eq("name", "starter").maybeSingle()).data
    if (!tier) return { error: "Couldn't find your plan.", status: 500 }
  }
  const feesThrough = new Date().toISOString()
  const due = await outstandingFees(merchantId)
  const planAmount = input.kind === "plan" ? Math.round(Number(tier.price_npr) * months * (1 - (PERIOD_DISCOUNT[months] || 0))) : 0
  const feeAmount = due.fees
  if (input.kind === "fees" && feeAmount < MIN_ONLINE_PAYMENT_NPR) {
    return { error: feeAmount > 0 ? `Fees under Rs. ${MIN_ONLINE_PAYMENT_NPR} roll over to your next bill.` : "You have no payment fees to pay.", status: 400 }
  }
  const label = input.kind === "plan"
    ? `Torcia ${tier.display_name} plan (${months} month${months > 1 ? "s" : ""})${feeAmount > 0 ? " + payment fees" : ""}`
    : `Torcia payment fees (${feePct(tier)}% on dynamic QR)`
  return {
    kind: input.kind, tier, months, planAmount, feeAmount, feesThrough, label, feesReady: due.ready,
    total: Math.round((planAmount + feeAmount) * 100) / 100,
  }
}

/** Records a pending plan / fee payment. Works before the fees migration too (plan-only, no fees). */
export async function recordPayment(input: {
  merchantId: string; userId: string; charge: Charge; provider: "khalti"; reference: string; traceId: string | null; expiresAt: string
}) {
  const c = input.charge
  const base = {
    merchant_id: input.merchantId, tier_id: c.tier.id, reference: input.reference, provider: input.provider,
    amount_npr: c.total, months: c.months, validation_trace_id: input.traceId, created_by: input.userId, expires_at: input.expiresAt,
  }
  const row = c.feesReady ? { ...base, kind: c.kind, plan_amount_npr: c.planAmount, fee_amount_npr: c.feeAmount, fees_through: c.feesThrough } : base
  const { data, error } = await supabaseAdmin.from("subscription_payments").insert(row).select("id").single()
  if (error || !data) {
    console.error("[BILLING] could not record payment:", error?.message)
    const notReady = /does not exist|violates check constraint|column/i.test(error?.message || "")
    return { error: notReady ? "Billing isn't ready yet: the database migration hasn't been applied." : "Couldn't start the payment." }
  }
  // Only the newest bill stays open, so fees are never billed twice. (An older one that was in fact
  // paid is still confirmed and settled; expiring it only hides it from checkout.)
  await supabaseAdmin.from("subscription_payments").update({ status: "expired" })
    .eq("merchant_id", input.merchantId).eq("status", "awaiting_payment").neq("id", data.id)
  return { id: data.id as string }
}

export type SettleResult = "paid" | "awaiting_payment" | "expired" | "failed" | "not_found" | "error"

async function activate(p: any, bankTxn: string, paidAmount: number, paidWith = "Khalti"): Promise<SettleResult> {
  const { data: activated, error } = await supabaseAdmin.rpc("activate_subscription", {
    p_payment_id: p.id, p_bank_txn_id: bankTxn, p_paid_amount: paidAmount,
  })
  if (error) {
    console.error("[BILLING] activate_subscription failed:", error.message)
    return "error"
  }
  if (activated && p.merchant?.email) {
    const { data: m } = await supabaseAdmin.from("merchants").select("current_period_end").eq("id", p.merchant_id).maybeSingle()
    await sendEmail({
      to: p.merchant.email,
      subject: p.kind === "fees" ? "Payment received: Torcia payment fees" : `Payment received: Torcia ${p.tier?.display_name || ""} plan`,
      html: receiptEmailHtml({
        businessName: p.merchant.business_name,
        planName: p.kind === "fees" ? "Payment fees" : p.tier?.display_name || "Torcia",
        amount: paidAmount,
        months: p.months,
        reference: p.reference,
        bankTxn,
        renewsOn: p.kind === "fees" ? null : m?.current_period_end || null,
        paidWith,
        fees: Number(p.fee_amount_npr || 0),
      }),
    }).catch(() => null)
  }
  const { data: after } = await supabaseAdmin.from("subscription_payments").select("status").eq("id", p.id).maybeSingle()
  return (after?.status as SettleResult) || "paid"
}

/** Confirms a Khalti payment with Khalti's lookup API (never the browser's redirect parameters). */
async function settleKhalti(p: any): Promise<SettleResult> {
  if (!khaltiConfigured()) return "error"
  if (!p.validation_trace_id) return "error"
  const look = await khaltiLookup(p.validation_trace_id)
  if (!look) return p.status as SettleResult
  if (look.status === "Completed" && !look.refunded) {
    if (look.totalPaisa < Math.round(Number(p.amount_npr) * 100)) {
      await supabaseAdmin.from("subscription_payments").update({ status: "failed" }).eq("id", p.id).eq("status", "awaiting_payment")
      return "failed"
    }
    return activate(p, look.transactionId || p.validation_trace_id, look.totalPaisa / 100, "Khalti")
  }
  if (look.status === "Expired" || look.status === "User canceled") {
    await supabaseAdmin.from("subscription_payments").update({ status: look.status === "Expired" ? "expired" : "failed" }).eq("id", p.id).eq("status", "awaiting_payment")
    return look.status === "Expired" ? "expired" : "failed"
  }
  // Initiated / Pending / anything else: not paid (yet).
  return p.status as SettleResult
}

/**
 * Checks with Khalti whether a plan / fee payment went through and, if so, activates it exactly once.
 * Safe to call concurrently (the database function only activates a payment that is still unpaid).
 */
export async function settleSubscriptionPayment(reference: string): Promise<SettleResult> {
  const { data: p } = await supabaseAdmin
    .from("subscription_payments")
    .select("*, tier:subscription_tiers(display_name), merchant:merchants(business_name, email)")
    .eq("reference", reference)
    .maybeSingle()
  if (!p) return "not_found"
  if (p.status === "paid") return "paid"
  if (p.provider !== "khalti") return p.status as SettleResult
  return p.status === "awaiting_payment" || p.status === "expired" || p.status === "failed" ? settleKhalti(p) : (p.status as SettleResult)
}
