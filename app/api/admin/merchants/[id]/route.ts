import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin/auth"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantLimits, planDefaults, LIMIT_KEYS } from "@/lib/merchant-limits"
import { readRestrictions } from "@/lib/kyc"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Everything an admin needs about one merchant. Never returns credentials or encrypted IDs. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  const g = await requireAdmin("merchants.read")
  if (!g.ok) return g.res

  const since30 = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const [m, kyc, team, channels, pay, subs, notes, audit, orders, tiers, extra] = await Promise.all([
    supabaseAdmin.from("merchants").select("id, user_id, business_name, email, phone, website, store_category, country, created_at, kyc_status, kyc_approved_at, suspended_at, suspension_reason, current_period_end, subscription_status, ai_replies_used, auto_orders_used, vision_ai_used, usage_reset_at, rate_limits, tier:subscription_tiers(id, name, display_name, price_npr, max_ai_replies, max_auto_orders, max_products, max_channels, max_team_members)").eq("id", id).maybeSingle(),
    supabaseAdmin.from("merchant_kyc").select("status, legal_name, business_type, registration_number, pan_vat_number, registered_address, owner_full_name, owner_phone, owner_id_type, owner_id_last4, documents, submitted_at, reviewed_at, review_note, rejection_reason").eq("merchant_id", id).maybeSingle(),
    supabaseAdmin.from("team_members").select("id, name, email, role, status").eq("merchant_id", id),
    supabaseAdmin.from("integrations").select("platform, is_active, created_at").eq("merchant_id", id),
    supabaseAdmin.from("payment_credentials").select("provider, is_connected, is_active, merchant_code, last_login_at").eq("merchant_id", id),
    supabaseAdmin.from("subscription_payments").select("reference, amount_npr, months, status, paid_at, created_at, tier:subscription_tiers(display_name)").eq("merchant_id", id).order("created_at", { ascending: false }).limit(15),
    supabaseAdmin.from("merchant_notifications").select("id, title, severity, kind, created_at, read_at, emailed").eq("merchant_id", id).order("created_at", { ascending: false }).limit(15),
    supabaseAdmin.from("audit_logs").select("action, actor_type, details, created_at").eq("merchant_id", id).order("created_at", { ascending: false }).limit(25),
    supabaseAdmin.from("orders").select("status, amount").eq("merchant_id", id).gte("created_at", since30).limit(5000),
    supabaseAdmin.from("subscription_tiers").select("id, name, display_name, price_npr").order("price_npr"),
    // Columns added by later migrations; `*` keeps this working before they're applied.
    supabaseAdmin.from("merchants").select("*").eq("id", id).maybeSingle(),
  ])
  if (!m.data) return NextResponse.json({ error: "Merchant not found" }, { status: 404 })

  const { data: owner } = m.data.user_id ? await supabaseAdmin.auth.admin.getUserById(m.data.user_id) : { data: null as any }
  const tier = Array.isArray((m.data as any).tier) ? (m.data as any).tier[0] : (m.data as any).tier
  const paid = (orders.data || []).filter((o) => ["paid", "processing", "shipped", "delivered"].includes(o.status))

  return NextResponse.json({
    merchant: { ...m.data, tier, owner_email: owner?.user?.email || null, owner_last_sign_in: owner?.user?.last_sign_in_at || null },
    kyc: kyc.data,
    team: team.data || [],
    channels: channels.data || [],
    payments: pay.data || [],
    subscriptionPayments: subs.data || [],
    notifications: notes.data || [],
    audit: audit.data || [],
    orders30: { count: orders.data?.length || 0, paid: paid.length, gmv: paid.reduce((s, o) => s + Number(o.amount || 0), 0) },
    limits: { effective: await getMerchantLimits(id), defaults: planDefaults(tier?.name), overrides: m.data.rate_limits || {}, keys: LIMIT_KEYS },
    tiers: tiers.data || [],
    restrictions: readRestrictions((extra.data as any)?.restrictions),
    restrictionsReady: !!extra.data && "restrictions" in (extra.data as any),
  }, { headers: { "Cache-Control": "private, no-store" } })
}
