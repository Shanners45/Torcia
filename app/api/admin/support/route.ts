import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin/auth"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { NOT_READY, isMissingTable } from "@/lib/support"

const PAGE = 30

/** Torcia's support queue: tickets from every merchant, filtered by status. */
export async function GET(req: Request) {
  const g = await requireAdmin("support.read")
  if (!g.ok) return g.res
  const url = new URL(req.url)
  const status = url.searchParams.get("status") || "active"
  const page = Math.max(0, Number(url.searchParams.get("page")) || 0)

  let q = supabaseAdmin.from("support_tickets")
    .select("id, merchant_id, subject, category, status, priority, last_author, last_message_at, created_at, merchant:merchants(business_name)", { count: "exact" })
  if (status === "active") q = q.in("status", ["open", "waiting_on_merchant"])
  else if (["open", "waiting_on_merchant", "resolved", "closed"].includes(status)) q = q.eq("status", status)
  const { data, count, error } = await q.order("last_message_at", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
  if (isMissingTable(error)) return NextResponse.json({ tickets: [], total: 0, notReady: NOT_READY })
  if (error) return NextResponse.json({ error: "Couldn't load tickets." }, { status: 500 })

  const { count: waiting } = await supabaseAdmin.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "open")
  return NextResponse.json({ tickets: data, total: count || 0, pageSize: PAGE, waitingOnTorcia: waiting || 0 })
}
