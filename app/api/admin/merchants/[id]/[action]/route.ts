import { NextResponse } from "next/server"
import { z } from "zod"
import { requireAdmin } from "@/lib/admin/auth"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { audit } from "@/lib/security/audit"
import { notifyMerchant } from "@/lib/notifications"
import { LIMIT_KEYS } from "@/lib/merchant-limits"
import { FEATURES, FEATURE_LABEL, readRestrictions, type Feature } from "@/lib/kyc"
import { rateLimit } from "@/lib/security/rate-limit"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const code = z.string().regex(/^\d{6}$/).optional()

const Kyc = z.object({ decision: z.enum(["approve", "reject", "resubmit"]), reason: z.string().trim().max(500).optional(), note: z.string().trim().max(1000).optional() })
const Subscription = z.object({
  tierId: z.string().uuid(),
  periodEnd: z.string().datetime().nullable(),
  reason: z.string().trim().min(5, "Give a reason (at least 5 characters)").max(300),
  code,
})
const Status = z.object({ action: z.enum(["suspend", "reactivate"]), reason: z.string().trim().max(300).optional(), code })
const Limits = z.object({ overrides: z.record(z.string(), z.number().int().min(0).max(100000).nullable()), code })
const Notify = z.object({
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().max(2000).optional(),
  severity: z.enum(["info", "success", "warning", "critical"]).default("info"),
  email: z.boolean().default(false),
  link: z.string().trim().max(200).regex(/^\/dashboard(\/[\w\-/?=&]*)?$/, "Link must be a dashboard path").optional(),
})

const Restriction = z.object({
  feature: z.enum(FEATURES),
  off: z.boolean(),
  reason: z.string().trim().max(300).optional(),
  code,
})
const Reminder = z.object({ note: z.string().trim().max(500).optional() })

const bad = (e: z.ZodError) => NextResponse.json({ error: Object.values(e.flatten().fieldErrors).flat()[0] || "Invalid request" }, { status: 400 })

export async function POST(req: Request, { params }: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  const body = await req.json().catch(() => null)

  // Authenticate before touching any merchant data (no existence oracle for outsiders). Each action
  // below then checks its own, stricter permission (and 2FA step-up where needed).
  const base = await requireAdmin("merchants.read")
  if (!base.ok) return base.res

  const { data: merchant } = await supabaseAdmin.from("merchants").select("*").eq("id", id).maybeSingle()
  if (!merchant) return NextResponse.json({ error: "Merchant not found" }, { status: 404 })

  // ── KYC decision ──────────────────────────────────────────────────────────
  if (action === "kyc") {
    const g = await requireAdmin("kyc.review")
    if (!g.ok) return g.res
    const p = Kyc.safeParse(body); if (!p.success) return bad(p.error)
    const { decision, reason, note } = p.data
    if (decision !== "approve" && !reason) return NextResponse.json({ error: "Tell the merchant what's wrong or missing." }, { status: 400 })
    const { data: kyc } = await supabaseAdmin.from("merchant_kyc").select("status, owner_id_number_enc, documents").eq("merchant_id", id).maybeSingle()
    if (!kyc || !["pending", "approved", "resubmit", "rejected"].includes(kyc.status)) return NextResponse.json({ error: "This merchant hasn't submitted KYC." }, { status: 409 })
    if (decision === "approve" && (!kyc.owner_id_number_enc || !Array.isArray(kyc.documents) || kyc.documents.length < 2)) {
      return NextResponse.json({ error: "Can't approve: the submission is missing the owner ID or documents." }, { status: 409 })
    }
    const status = decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "resubmit"
    const now = new Date().toISOString()
    await supabaseAdmin.from("merchant_kyc").update({
      status, reviewed_at: now, reviewed_by: g.admin.id, review_note: note || null, rejection_reason: decision === "approve" ? null : reason, updated_at: now,
    }).eq("merchant_id", id)
    await supabaseAdmin.from("merchants").update({ kyc_status: status, kyc_approved_at: decision === "approve" ? now : null }).eq("id", id)
    await audit({ merchantId: id, actorId: g.admin.id, actorType: "admin", action: `admin.kyc_${status}`, details: { admin: g.admin.email, reason, note }, req })
    await notifyMerchant({
      merchantId: id, kind: "kyc", email: true, link: decision === "approve" ? "/dashboard" : "/dashboard/settings?tab=verification", createdBy: g.admin.id,
      severity: decision === "approve" ? "success" : "warning",
      title: decision === "approve" ? "Your business is verified 🎉" : decision === "reject" ? "Your verification wasn't approved" : "We need a few more details for your verification",
      body: decision === "approve"
        ? "Automatic QR payments are now unlocked: connect Fonepay or NepalPay in Payments and Torcia AI will confirm each payment with the bank for you."
        : `Reason: ${reason}\n\nOpen Verification in your dashboard to update and resubmit.`,
    })
    return NextResponse.json({ ok: true, status })
  }

  // ── Plan / period (finance, step-up) ───────────────────────────────────────
  if (action === "subscription") {
    const p = Subscription.safeParse(body); if (!p.success) return bad(p.error)
    const g = await requireAdmin("subscriptions.manage", { stepUp: true, stepUpCode: p.data.code })
    if (!g.ok) return g.res
    const { data: tier } = await supabaseAdmin.from("subscription_tiers").select("id, name, display_name, price_npr").eq("id", p.data.tierId).maybeSingle()
    if (!tier) return NextResponse.json({ error: "Unknown plan" }, { status: 400 })
    const periodEnd = tier.price_npr > 0 ? p.data.periodEnd : null
    if (tier.price_npr > 0 && !periodEnd) return NextResponse.json({ error: "Paid plans need an end date." }, { status: 400 })
    await supabaseAdmin.from("merchants").update({ subscription_tier_id: tier.id, current_period_end: periodEnd, subscription_status: "active" }).eq("id", id)
    await audit({ merchantId: id, actorId: g.admin.id, actorType: "admin", action: "admin.subscription_changed", details: { admin: g.admin.email, from_tier: merchant.subscription_tier_id, to_tier: tier.id, from_end: merchant.current_period_end, to_end: periodEnd, reason: p.data.reason }, req })
    await notifyMerchant({
      merchantId: id, kind: "plan_changed", severity: "info", email: true, link: "/dashboard/billing", createdBy: g.admin.id,
      title: `Your plan is now ${tier.display_name}`,
      body: periodEnd ? `Active until ${new Date(periodEnd).toLocaleDateString("en-US", { timeZone: "Asia/Kathmandu", dateStyle: "long" })}.` : undefined,
    })
    return NextResponse.json({ ok: true })
  }

  // ── Suspend / reactivate (step-up) ─────────────────────────────────────────
  if (action === "status") {
    const p = Status.safeParse(body); if (!p.success) return bad(p.error)
    const g = await requireAdmin("merchants.suspend", { stepUp: true, stepUpCode: p.data.code })
    if (!g.ok) return g.res
    if (p.data.action === "suspend") {
      if (!p.data.reason || p.data.reason.length < 5) return NextResponse.json({ error: "Give a reason for suspending." }, { status: 400 })
      await supabaseAdmin.from("merchants").update({ suspended_at: new Date().toISOString(), suspension_reason: p.data.reason }).eq("id", id)
      // Stop collecting money immediately.
      await supabaseAdmin.from("payment_credentials").update({ is_active: false }).eq("merchant_id", id)
    } else {
      await supabaseAdmin.from("merchants").update({ suspended_at: null, suspension_reason: null }).eq("id", id)
    }
    await audit({ merchantId: id, actorId: g.admin.id, actorType: "admin", action: `admin.merchant_${p.data.action === "suspend" ? "suspended" : "reactivated"}`, details: { admin: g.admin.email, reason: p.data.reason }, req })
    await notifyMerchant({
      merchantId: id, kind: "account_status", email: true, createdBy: g.admin.id,
      severity: p.data.action === "suspend" ? "critical" : "success",
      title: p.data.action === "suspend" ? "Your Torcia account has been suspended" : "Your Torcia account is active again",
      body: p.data.action === "suspend" ? `Reason: ${p.data.reason}\nTorcia AI, payments and broadcasts are paused. Reply to this email to contact support.` : "Everything is switched back on. Re-enable your payment account in Payments.",
    })
    return NextResponse.json({ ok: true })
  }

  // ── Rate-limit overrides (step-up) ─────────────────────────────────────────
  if (action === "limits") {
    const p = Limits.safeParse(body); if (!p.success) return bad(p.error)
    const g = await requireAdmin("merchants.limits", { stepUp: true, stepUpCode: p.data.code })
    if (!g.ok) return g.res
    const next: Record<string, number> = {}
    for (const [k, v] of Object.entries(p.data.overrides)) {
      if (!(LIMIT_KEYS as string[]).includes(k)) return NextResponse.json({ error: `Unknown limit ${k}` }, { status: 400 })
      if (v !== null) next[k] = v
    }
    await supabaseAdmin.from("merchants").update({ rate_limits: next }).eq("id", id)
    await audit({ merchantId: id, actorId: g.admin.id, actorType: "admin", action: "admin.limits_changed", details: { admin: g.admin.email, from: merchant.rate_limits, to: next }, req })
    return NextResponse.json({ ok: true, overrides: next })
  }

  // ── Message the merchant ───────────────────────────────────────────────────
  if (action === "notify") {
    const g = await requireAdmin("notifications.send")
    if (!g.ok) return g.res
    const p = Notify.safeParse(body); if (!p.success) return bad(p.error)
    const created = await notifyMerchant({ merchantId: id, kind: "admin_message", createdBy: g.admin.id, ...p.data })
    await audit({ merchantId: id, actorId: g.admin.id, actorType: "admin", action: "admin.notification_sent", details: { admin: g.admin.email, title: p.data.title, email: p.data.email }, req })
    return NextResponse.json({ ok: created })
  }

  // ── Switch one feature off/on, with a reason the merchant sees (step-up) ──────
  if (action === "restrictions") {
    const p = Restriction.safeParse(body); if (!p.success) return bad(p.error)
    const g = await requireAdmin("merchants.suspend", { stepUp: true, stepUpCode: p.data.code })
    if (!g.ok) return g.res
    const { feature, off, reason } = p.data
    if (off && (!reason || reason.length < 5)) return NextResponse.json({ error: "Give the merchant a reason (at least 5 characters)." }, { status: 400 })
    if (!("restrictions" in merchant)) return NextResponse.json({ error: "Feature switches need the latest database migration." }, { status: 409 })
    const next: Record<string, unknown> = { ...readRestrictions(merchant.restrictions) }
    if (off) next[feature] = { off: true, reason, at: new Date().toISOString(), by: g.admin.email }
    else delete next[feature]
    const { error } = await supabaseAdmin.from("merchants").update({ restrictions: next }).eq("id", id)
    if (error) return NextResponse.json({ error: "Couldn't save. Try again." }, { status: 500 })
    await audit({ merchantId: id, actorId: g.admin.id, actorType: "admin", action: off ? "admin.feature_restricted" : "admin.feature_restored", details: { admin: g.admin.email, feature, reason }, req })
    const label = FEATURE_LABEL[feature as Feature]
    await notifyMerchant({
      merchantId: id, kind: "account_status", email: true, createdBy: g.admin.id,
      severity: off ? "warning" : "success",
      title: off ? `${label} switched off on your store` : `${label} switched back on`,
      body: off ? `Reason: ${reason}\nEverything else keeps working. Reply from Help & support if you have questions.` : "This feature is working again on your store.",
      link: off ? "/dashboard/support" : undefined,
    })
    return NextResponse.json({ ok: true, restrictions: next })
  }

  // ── Remind the merchant to pay their Torcia subscription ──────────────────────
  if (action === "reminder") {
    const g = await requireAdmin("notifications.send")
    if (!g.ok) return g.res
    const p = Reminder.safeParse(body ?? {}); if (!p.success) return bad(p.error)
    const rl = await rateLimit("admin-payment-reminder", id, 3, 24 * 3600)
    if (!rl.ok) return NextResponse.json({ error: "This merchant was already reminded 3 times today." }, { status: 429 })
    const { data: tier } = merchant.subscription_tier_id
      ? await supabaseAdmin.from("subscription_tiers").select("name").eq("id", merchant.subscription_tier_id).maybeSingle()
      : { data: null }
    const end = merchant.current_period_end ? new Date(merchant.current_period_end) : null
    const overdue = !!end && end.getTime() < Date.now()
    const when = end ? end.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null
    const title = overdue ? "Your Torcia plan has expired" : "Your Torcia plan renewal is due"
    const lines = [
      `${tier?.name ? `Plan: ${tier.name}. ` : ""}${when ? (overdue ? `It ended on ${when}.` : `It renews on ${when}.`) : "Please renew to keep every feature running."}`,
      "Pay from Billing in your dashboard; it only takes a minute.",
      p.data.note || "",
    ].filter(Boolean)
    const ok = await notifyMerchant({ merchantId: id, kind: "billing", email: true, createdBy: g.admin.id, severity: overdue ? "critical" : "warning", title, body: lines.join("\n"), link: "/dashboard/billing" })
    await audit({ merchantId: id, actorId: g.admin.id, actorType: "admin", action: "admin.payment_reminder_sent", details: { admin: g.admin.email, overdue }, req })
    return NextResponse.json({ ok })
  }

  return NextResponse.json({ error: "Not found" }, { status: 404 })
}
