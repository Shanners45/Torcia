import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin/auth"
import { supabaseAdmin } from "@/lib/supabase/admin"

/** Subscription payments + plans that are ending soon or have lapsed. */
export async function GET(req: Request) {
  const g = await requireAdmin("subscriptions.read")
  if (!g.ok) return g.res
  const url = new URL(req.url)
  const status = url.searchParams.get("status") || ""
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1)
  const now = new Date().toISOString()

  let pq = supabaseAdmin.from("subscription_payments")
    .select("id, reference, amount_npr, paid_amount_npr, months, status, bank_txn_id, created_at, paid_at, merchant:merchants(id, business_name), tier:subscription_tiers(display_name)", { count: "exact" })
  if (["awaiting_payment", "paid", "failed", "expired"].includes(status)) pq = pq.eq("status", status)

  const [payments, expiring, lapsed] = await Promise.all([
    pq.order("created_at", { ascending: false }).range((page - 1) * 30, page * 30 - 1),
    supabaseAdmin.from("merchants").select("id, business_name, email, current_period_end, tier:subscription_tiers!inner(display_name, price_npr)")
      .gte("current_period_end", now).lte("current_period_end", new Date(Date.now() + 14 * 86_400_000).toISOString()).gt("tier.price_npr", 0).order("current_period_end").limit(50),
    supabaseAdmin.from("merchants").select("id, business_name, email, current_period_end, tier:subscription_tiers!inner(display_name, price_npr)")
      .lt("current_period_end", now).gt("tier.price_npr", 0).order("current_period_end", { ascending: false }).limit(50),
  ])
  return NextResponse.json({ payments: payments.data || [], total: payments.count || 0, page, expiring: expiring.data || [], lapsed: lapsed.data || [] })
}
