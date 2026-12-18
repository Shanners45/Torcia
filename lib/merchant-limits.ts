// Per-merchant rate limits: plan defaults, optionally overridden by a Torcia admin
// (merchants.rate_limits JSON). Protects AI spend, WhatsApp quality rating and payment providers.
import { supabaseAdmin } from "./supabase/admin"
import { rateLimit } from "./security/rate-limit"

export type LimitKey = "ai_replies_per_minute" | "customer_messages_per_minute" | "payment_qr_per_hour" | "broadcasts_per_day"

export const LIMIT_LABEL: Record<LimitKey, string> = {
  ai_replies_per_minute: "AI replies per minute (whole store)",
  customer_messages_per_minute: "Messages per customer per minute (spam guard)",
  payment_qr_per_hour: "Payment QRs per hour",
  broadcasts_per_day: "Broadcast sends per day",
}

const PLAN_DEFAULTS: Record<string, Record<LimitKey, number>> = {
  starter: { ai_replies_per_minute: 20, customer_messages_per_minute: 12, payment_qr_per_hour: 30, broadcasts_per_day: 1 },
  plus: { ai_replies_per_minute: 60, customer_messages_per_minute: 15, payment_qr_per_hour: 120, broadcasts_per_day: 3 },
  pro: { ai_replies_per_minute: 150, customer_messages_per_minute: 20, payment_qr_per_hour: 600, broadcasts_per_day: 10 },
}

export const LIMIT_KEYS = Object.keys(LIMIT_LABEL) as LimitKey[]
export const planDefaults = (plan?: string | null) => PLAN_DEFAULTS[plan || "starter"] || PLAN_DEFAULTS.starter

export async function getMerchantLimits(merchantId: string): Promise<Record<LimitKey, number>> {
  const { data } = await supabaseAdmin.from("merchants").select("rate_limits, tier:subscription_tiers(name)").eq("id", merchantId).maybeSingle()
  const tier = Array.isArray((data as any)?.tier) ? (data as any).tier[0] : (data as any)?.tier
  const base = { ...planDefaults(tier?.name) }
  const overrides = (data as any)?.rate_limits || {}
  for (const k of LIMIT_KEYS) {
    const v = Number(overrides[k])
    if (Number.isFinite(v) && v >= 0) base[k] = Math.floor(v)
  }
  return base
}

const WINDOW: Record<LimitKey, number> = { ai_replies_per_minute: 60, customer_messages_per_minute: 60, payment_qr_per_hour: 3600, broadcasts_per_day: 86400 }

/** Consumes one unit of a merchant limit. `subject` narrows it (e.g. one customer). */
export async function checkMerchantLimit(merchantId: string, key: LimitKey, subject = "") {
  const limits = await getMerchantLimits(merchantId).catch(() => planDefaults("starter"))
  const limit = limits[key]
  if (limit === 0) return { ok: false, limit }
  const r = await rateLimit(`m-${key}`, `${merchantId}${subject ? ":" + subject : ""}`, limit, WINDOW[key])
  return { ok: r.ok, limit }
}
