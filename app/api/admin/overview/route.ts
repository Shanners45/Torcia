import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin/auth"
import { supabaseAdmin } from "@/lib/supabase/admin"

export async function GET() {
  const g = await requireAdmin("overview.read")
  if (!g.ok) return g.res
  const soon = new Date(Date.now() + 14 * 86_400_000).toISOString()
  const [stats, kyc, expiring, payments, signups] = await Promise.all([
    supabaseAdmin.rpc("admin_overview"),
    supabaseAdmin.from("merchant_kyc").select("merchant_id, legal_name, submitted_at, merchant:merchants(business_name, email)").eq("status", "pending").order("submitted_at", { ascending: true }).limit(6),
    supabaseAdmin.from("merchants").select("id, business_name, current_period_end, tier:subscription_tiers(display_name, price_npr)").gte("current_period_end", new Date().toISOString()).lte("current_period_end", soon).order("current_period_end").limit(6),
    supabaseAdmin.from("subscription_payments").select("id, reference, amount_npr, paid_at, months, merchant:merchants(business_name), tier:subscription_tiers(display_name)").eq("status", "paid").order("paid_at", { ascending: false }).limit(8),
    supabaseAdmin.from("merchants").select("created_at").gte("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).limit(5000),
  ])
  if (stats.error) return NextResponse.json({ error: "Overview unavailable. Is the admin migration applied?" }, { status: 503 })

  // Signups per day, last 30 days (for the sparkline).
  const days: Record<string, number> = {}
  for (let i = 29; i >= 0; i--) days[new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10)] = 0
  for (const r of signups.data || []) { const d = String(r.created_at).slice(0, 10); if (d in days) days[d]++ }

  return NextResponse.json({
    stats: stats.data,
    kycQueue: kyc.data || [],
    expiring: expiring.data || [],
    payments: payments.data || [],
    signups: Object.entries(days).map(([date, count]) => ({ date, count })),
  }, { headers: { "Cache-Control": "private, no-store" } })
}
