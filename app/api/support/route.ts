import { NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { notifyAdmins } from "@/lib/notifications"
import { audit } from "@/lib/security/audit"
import { NewTicket, NOT_READY, SUPPORT_CATEGORIES, isMissingTable } from "@/lib/support"

/** The store's support tickets with Torcia, newest activity first. */
export async function GET() {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { data, error } = await supabaseAdmin.from("support_tickets")
    .select("id, subject, category, status, priority, last_author, last_message_at, created_at")
    .eq("merchant_id", session.merchantId).order("last_message_at", { ascending: false }).limit(100)
  if (isMissingTable(error)) return NextResponse.json({ tickets: [], notReady: NOT_READY })
  if (error) return NextResponse.json({ error: "Couldn't load your tickets." }, { status: 500 })
  return NextResponse.json({ tickets: data })
}

/** Opens a ticket with Torcia. Torcia staff are emailed. */
export async function POST(req: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const rl = await rateLimit("support-new", session.user.id, 5, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)
  const parsed = NewTicket.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: Object.values(parsed.error.flatten().fieldErrors).flat()[0] || "Check the form." }, { status: 400 })
  const { subject, category, body } = parsed.data

  const { data: ticket, error } = await supabaseAdmin.from("support_tickets")
    .insert({ merchant_id: session.merchantId, created_by: session.user.id, subject, category, status: "open", last_author: "merchant" })
    .select("id").single()
  if (isMissingTable(error)) return NextResponse.json({ error: NOT_READY }, { status: 503 })
  if (error || !ticket) return NextResponse.json({ error: "Couldn't open the ticket. Try again." }, { status: 500 })
  await supabaseAdmin.from("support_messages").insert({
    ticket_id: ticket.id, merchant_id: session.merchantId, author_type: "merchant", author_id: session.user.id,
    author_name: session.user.email || "Merchant", body,
  })

  const { data: m } = await supabaseAdmin.from("merchants").select("business_name").eq("id", session.merchantId).maybeSingle()
  await notifyAdmins(`Support: ${subject.slice(0, 80)} (${m?.business_name || "merchant"})`, `${SUPPORT_CATEGORIES[category]}\n\n${body}`, `/admin/support/${ticket.id}`)
  await audit({ merchantId: session.merchantId, actorId: session.user.id, action: "support.ticket_opened", details: { ticket: ticket.id, category }, req })
  return NextResponse.json({ id: ticket.id })
}
