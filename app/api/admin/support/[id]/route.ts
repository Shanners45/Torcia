import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin/auth"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { notifyMerchant } from "@/lib/notifications"
import { audit } from "@/lib/security/audit"
import { NOT_READY, Reply, SUPPORT_STATUS, isMissingTable } from "@/lib/support"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireAdmin("support.read")
  if (!g.ok) return g.res
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const { data: ticket, error } = await supabaseAdmin.from("support_tickets")
    .select("*, merchant:merchants(id, business_name, email, kyc_status, suspended_at)").eq("id", id).maybeSingle()
  if (isMissingTable(error)) return NextResponse.json({ error: NOT_READY }, { status: 503 })
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const { data: messages } = await supabaseAdmin.from("support_messages")
    .select("id, author_type, author_name, body, created_at").eq("ticket_id", id).order("created_at", { ascending: true }).limit(500)
  return NextResponse.json({ ticket, messages: messages || [] })
}

/** Torcia staff reply and/or change status/priority. The merchant is notified in-app and by email. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireAdmin("support.reply")
  if (!g.ok) return g.res
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const parsed = Reply.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Write a reply or pick a status." }, { status: 400 })
  const { body, status, priority } = parsed.data

  const { data: ticket } = await supabaseAdmin.from("support_tickets").select("id, merchant_id, subject, status").eq("id", id).maybeSingle()
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const now = new Date().toISOString()
  if (body) {
    await supabaseAdmin.from("support_messages").insert({
      ticket_id: id, merchant_id: ticket.merchant_id, author_type: "torcia", author_id: g.admin.id, author_name: `${g.admin.name || "Torcia"} (Torcia)`, body,
    })
  }
  // Replying hands the ticket to the merchant unless staff chose a status.
  const nextStatus = status || (body ? "waiting_on_merchant" : ticket.status)
  await supabaseAdmin.from("support_tickets").update({
    status: nextStatus, updated_at: now, ...(priority ? { priority } : {}), ...(body ? { last_author: "torcia", last_message_at: now } : {}),
  }).eq("id", id)

  if (body || (status && status !== ticket.status)) {
    await notifyMerchant({
      merchantId: ticket.merchant_id, kind: "support", email: true, createdBy: g.admin.id, severity: "info",
      title: body ? `Torcia replied: ${String(ticket.subject).slice(0, 100)}` : `Ticket ${SUPPORT_STATUS[nextStatus as keyof typeof SUPPORT_STATUS].label.toLowerCase()}: ${String(ticket.subject).slice(0, 100)}`,
      body: body || undefined,
      link: `/dashboard/support?t=${id}`,
    })
  }
  await audit({ merchantId: ticket.merchant_id, actorId: g.admin.id, actorType: "admin", action: "admin.support_updated", details: { admin: g.admin.email, ticket: id, status: nextStatus, replied: !!body }, req })
  return NextResponse.json({ ok: true, status: nextStatus })
}
