import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin/auth"
import { supabaseAdmin } from "@/lib/supabase/admin"

const PAGE = 25
const KYC = ["not_submitted", "pending", "approved", "rejected", "resubmit"]

/** Merchant directory with server-side search, filters and pagination. */
export async function GET(req: Request) {
  const g = await requireAdmin("merchants.read")
  if (!g.ok) return g.res
  const url = new URL(req.url)
  const page = Math.max(1, Math.min(1000, Number(url.searchParams.get("page")) || 1))
  const q = (url.searchParams.get("q") || "").trim().slice(0, 80).replace(/[%,()*\\]/g, " ")
  const kyc = url.searchParams.get("kyc") || ""
  const plan = url.searchParams.get("plan") || ""
  const status = url.searchParams.get("status") || ""
  const sort = url.searchParams.get("sort") === "period_end" ? "current_period_end" : "created_at"

  let query = supabaseAdmin
    .from("merchants")
    .select("id, business_name, email, phone, store_category, created_at, kyc_status, suspended_at, current_period_end, subscription_status, ai_replies_used, auto_orders_used, tier:subscription_tiers!inner(name, display_name, price_npr)", { count: "exact" })
  if (q) query = query.or(`business_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`)
  if (KYC.includes(kyc)) query = query.eq("kyc_status", kyc)
  if (["starter", "plus", "pro"].includes(plan)) query = query.eq("tier.name", plan)
  const now = new Date().toISOString()
  if (status === "suspended") query = query.not("suspended_at", "is", null)
  if (status === "active") query = query.is("suspended_at", null)
  if (status === "expiring") query = query.gte("current_period_end", now).lte("current_period_end", new Date(Date.now() + 7 * 86_400_000).toISOString())
  if (status === "lapsed") query = query.lt("current_period_end", now)

  const { data, count, error } = await query
    .order(sort, { ascending: sort === "current_period_end", nullsFirst: false })
    .range((page - 1) * PAGE, page * PAGE - 1)
  if (error) return NextResponse.json({ error: "Couldn't load merchants." }, { status: 500 })
  return NextResponse.json({ rows: data || [], total: count || 0, page, pageSize: PAGE })
}
