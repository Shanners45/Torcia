import { NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession, listStoreAccess } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { notifyAdmins } from "@/lib/notifications"
import { audit } from "@/lib/security/audit"
import { NOT_READY, isMissingTable } from "@/lib/support"

const DELETION_SUBJECT = "Account deletion request"

const Body = z.object({
  confirm: z.literal("DELETE"),
  reason: z.string().trim().max(1000).optional().default(""),
})

/**
 * Asks Torcia to close the signed-in account. Instantly opens a support ticket with a written
 * confirmation of everything that will be deleted. Staff carry it out; nothing is deleted here.
 * Asking twice returns the open request instead of opening another.
 */
export async function POST(req: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const rl = await rateLimit("account-close", session.user.id, 3, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Type DELETE to confirm." }, { status: 400 })

  // Already asked? Send them back to that ticket.
  const { data: existing, error: exErr } = await supabaseAdmin.from("support_tickets").select("id")
    .eq("created_by", session.user.id).eq("subject", DELETION_SUBJECT).in("status", ["open", "waiting_on_merchant"])
    .limit(1).maybeSingle()
  if (isMissingTable(exErr)) return NextResponse.json({ error: NOT_READY }, { status: 503 })
  if (existing) return NextResponse.json({ id: existing.id, existing: true })

  const access = await listStoreAccess(session.user)
  const ids = access.map((a) => a.merchantId)
  const { data: rows } = ids.length
    ? await supabaseAdmin.from("merchants").select("id, business_name").in("id", ids)
    : { data: [] as { id: string; business_name: string | null }[] }
  const nameOf = (id: string) => rows?.find((r) => r.id === id)?.business_name || "Unnamed store"
  const owned = access.filter((a) => a.role === "owner").map((a) => nameOf(a.merchantId))
  const member = access.filter((a) => a.role !== "owner").map((a) => nameOf(a.merchantId))
  const email = session.user.email || "your email"

  const { data: ticket, error } = await supabaseAdmin.from("support_tickets")
    .insert({ merchant_id: session.merchantId, created_by: session.user.id, subject: DELETION_SUBJECT, category: "account", status: "open", priority: "high", last_author: "torcia" })
    .select("id").single()
  if (isMissingTable(error)) return NextResponse.json({ error: NOT_READY }, { status: 503 })
  if (error || !ticket) return NextResponse.json({ error: "Couldn't send the request. Try again." }, { status: 500 })

  const request = [
    `I want to close my Torcia account (${email}) and have my data deleted.`,
    parsed.data.reason ? `\nReason: ${parsed.data.reason}` : "",
  ].join("")

  const confirmation = [
    `We've received your request to close the Torcia account for ${email}.`,
    ``,
    `Once we complete it, the following will be permanently deleted and can't be recovered:`,
    `• Your sign-in, profile, photo and two-factor settings`,
    owned.length
      ? `• The ${owned.length === 1 ? "store" : `${owned.length} stores`} you own: ${owned.join(", ")}. That includes ${owned.length === 1 ? "its" : "their"} products, orders, customers, chats, invoices, gift codes, broadcasts, automations, connected channels, team access and payment settings`
      : `• You don't own any stores, so no store data is deleted`,
    member.length ? `• Your access to ${member.join(", ")} (those stores stay; only your access is removed)` : "",
    `• Any active plan is cancelled with no further charges. Paid invoices and payment records we must keep by law are kept, without your profile, for as long as required.`,
    ``,
    `What happens next: we'll confirm it's really you, then complete the deletion within 7 days and reply here when it's done.`,
    `Changed your mind? Reply "Cancel" on this ticket before then and nothing will be deleted.`,
  ].filter((l) => l !== "").join("\n").replace(/\n(What happens next)/, "\n\n$1")

  await supabaseAdmin.from("support_messages").insert([
    { ticket_id: ticket.id, merchant_id: session.merchantId, author_type: "merchant", author_id: session.user.id, author_name: email, body: request },
    { ticket_id: ticket.id, merchant_id: session.merchantId, author_type: "torcia", author_id: null, author_name: "Torcia", body: confirmation },
  ])

  await notifyAdmins(`Account deletion request: ${email}`, `${owned.length} owned store(s): ${owned.join(", ") || "none"}\n\n${parsed.data.reason || "No reason given."}`, `/admin/support/${ticket.id}`)
  await audit({ merchantId: session.merchantId, actorId: session.user.id, action: "account.close_requested", details: { ticket: ticket.id, ownedStores: owned.length }, req })
  return NextResponse.json({ id: ticket.id })
}
