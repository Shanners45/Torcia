import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin/auth"
import { supabaseAdmin } from "@/lib/supabase/admin"

export async function GET(req: Request) {
  const g = await requireAdmin("audit.read")
  if (!g.ok) return g.res
  const url = new URL(req.url)
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1)
  const action = (url.searchParams.get("action") || "").replace(/[^a-z_.]/g, "").slice(0, 60)
  const merchant = url.searchParams.get("merchant") || ""
  let q = supabaseAdmin.from("audit_logs").select("id, action, actor_type, actor_id, details, ip, created_at, merchant:merchants(id, business_name)", { count: "exact" })
  if (action) q = q.like("action", `${action}%`)
  if (/^[0-9a-f-]{36}$/i.test(merchant)) q = q.eq("merchant_id", merchant)
  const { data, count, error } = await q.order("created_at", { ascending: false }).range((page - 1) * 50, page * 50 - 1)
  if (error) return NextResponse.json({ error: "Couldn't load the audit log." }, { status: 500 })
  return NextResponse.json({ rows: data || [], total: count || 0, page })
}
