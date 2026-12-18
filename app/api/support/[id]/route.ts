import { NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { notifyAdmins } from "@/lib/notifications"
import { NOT_READY, Reply, isMissingTable } from "@/lib/support"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function load(merchantId: string, id: string) {
  return supabaseAdmin.from("support_tickets").select("*").eq("id", id).eq("merchant_id", merchantId).maybeSingle()
}

/** A ticket and its messages (only the store's own tickets). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const { data: ticket, error } = await load(session.merchantId, id)
  if (isMissingTable(error)) return NextResponse.json({ error: NOT_READY }, { status: 503 })
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const { data: messages } = await supabaseAdmin.from("support_messages")
    .select("id, author_type, author_name, body, created_at").eq("ticket_id", id).order("created_at", { ascending: true }).limit(500)
  return NextResponse.json({ ticket, messages: messages || [] })
}

/** Merchant replies, or marks the ticket resolved / reopens it. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const rl = await rateLimit("support-reply", session.user.id, 30, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)
  const parsed = Reply.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Write a message first." }, { status: 400 })
  const { body, status } = parsed.data
  if (status && status !== "resolved" && status !== "open") return NextResponse.json({ error: "Not allowed" }, { status: 403 })

  const { data: ticket } = await load(session.merchantId, id)
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (ticket.status === "closed" && body) return NextResponse.json({ error: "This ticket is closed. Open a new one." }, { status: 409 })

  const now = new Date().toISOString()
  if (body) {
    await supabaseAdmin.from("support_messages").insert({
      ticket_id: id, merchant_id: session.merchantId, author_type: "merchant", author_id: session.user.id, author_name: session.user.email || "Merchant", body,
    })
  }
  // A merchant reply always puts the ball back in Torcia's court.
  const nextStatus = status || (body ? "open" : ticket.status)
  await supabaseAdmin.from("support_tickets").update({
    status: nextStatus, updated_at: now, ...(body ? { last_author: "merchant", last_message_at: now } : {}),
  }).eq("id", id)
  if (body) await notifyAdmins(`Support reply: ${String(ticket.subject).slice(0, 80)}`, body, `/admin/support/${id}`)
  return NextResponse.json({ ok: true, status: nextStatus })
}
