import { NextResponse, after } from "next/server"
import crypto from "crypto"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { handleInbound } from "@/lib/channels/inbound"
import { inboxDomain } from "@/lib/channels/send"
import { notifyMerchant } from "@/lib/notifications"

export const runtime = "nodejs"

/**
 * Inbound email for each store's address on the inbox domain (Resend "email.received" webhook).
 * Merchants forward their business email there; customers' replies come back to it too.
 * Signed with Svix headers; the body is fetched from Resend's API (webhooks carry only metadata).
 */
function validSvix(raw: string, h: Headers) {
  const secret = process.env.RESEND_WEBHOOK_SECRET
  const id = h.get("svix-id"), ts = h.get("svix-timestamp"), sig = h.get("svix-signature")
  if (!secret || !id || !ts || !sig) return false
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false // 5-minute replay window
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64")
  const expected = crypto.createHmac("sha256", key).update(`${id}.${ts}.${raw}`).digest("base64")
  return sig.split(" ").some((part) => {
    const [version, value] = part.split(",")
    if (version !== "v1" || !value) return false
    const a = Buffer.from(value), b = Buffer.from(expected)
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  })
}

const htmlToText = (html: string) => html
  .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
  .replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")

/** Keeps only the new part of a reply (drops "On ... wrote:" and quoted lines). */
function newPart(text: string) {
  const lines = text.replace(/\r/g, "").split("\n")
  const out: string[] = []
  for (const line of lines) {
    if (/^On .{4,200}wrote:\s*$/.test(line.trim()) || /^-{2,}\s*Original Message\s*-{2,}/i.test(line.trim()) || /^From: .+/.test(line.trim()) && out.length > 2) break
    if (line.trim().startsWith(">")) continue
    out.push(line)
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000)
}

const AUTOMATED = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?|notifications?)([+.-].*)?@/i

export async function POST(request: Request) {
  const raw = await request.text()
  if (!process.env.RESEND_WEBHOOK_SECRET) return new NextResponse("Not configured", { status: 503 })
  if (!validSvix(raw, request.headers)) return new NextResponse("Invalid signature", { status: 401 })
  let event: any
  try { event = JSON.parse(raw) } catch { return new NextResponse("Bad JSON", { status: 400 }) }
  if (event?.type !== "email.received") return NextResponse.json({ ok: true })

  const d = event.data || {}
  const domain = inboxDomain()
  if (!domain || !d.email_id) return NextResponse.json({ ok: true })
  const recipients: string[] = [...(d.to || []), ...(d.received_for || []), ...(d.cc || [])].map((a: string) => String(a).toLowerCase().replace(/^.*</, "").replace(/>.*$/, "").trim())
  const slug = recipients.find((a) => a.endsWith(`@${domain}`))?.split("@")[0]
  if (!slug) return NextResponse.json({ ok: true })

  const { data: integration } = await supabaseAdmin.from("integrations").select("merchant_id, is_active").eq("platform", "email").eq("platform_id", slug).maybeSingle()
  if (!integration || integration.is_active === false) return NextResponse.json({ ok: true })

  // Idempotency: Resend retries deliveries.
  const { data: seen } = await supabaseAdmin.from("webhook_events").select("id").eq("event_id", d.email_id).eq("source", "email").maybeSingle()
  if (seen) return NextResponse.json({ ok: true })
  await supabaseAdmin.from("webhook_events").insert({ event_id: d.email_id, source: "email", payload: {} })

  const merchantId = integration.merchant_id as string
  after(async () => {
    try {
      const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(d.email_id)}`, {
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, signal: AbortSignal.timeout(15_000),
      })
      const full = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(full?.message || `Resend ${res.status}`)
      const sender = String(d.from || full.from || "").toLowerCase().replace(/^.*</, "").replace(/>.*$/, "").trim()
      const subject = String(d.subject || full.subject || "").slice(0, 200)
      const body = newPart(full.text || htmlToText(full.html || ""))
      if (!sender) return

      // Gmail asks the new forwarding address to confirm: show the merchant the code instead of chatting.
      if (sender === "forwarding-noreply@google.com") {
        await notifyMerchant({ merchantId, kind: "channel", severity: "info", title: "Confirm Gmail forwarding", body: `${subject}\n\n${body.slice(0, 1200)}`, link: "/dashboard/channels", email: true })
        return
      }
      const headers = full.headers || {}
      const auto = AUTOMATED.test(sender) || sender.endsWith(`@${domain}`) || (headers["auto-submitted"] && headers["auto-submitted"] !== "no") || !!headers["list-unsubscribe"]
      const display = String(headers.from || "").replace(/<.*>/, "").replace(/"/g, "").trim()
      const isReply = /^(re|aw|sv):/i.test(subject)
      await handleInbound({
        channel: "email",
        merchantId,
        from: sender,
        name: display && !display.includes("@") ? display : null,
        text: `${subject && !isReply ? `${subject}\n\n` : ""}${body}`.trim() || subject || "(empty email)",
        platformMessageId: String(full.message_id || d.message_id || d.email_id),
        email: { subject, messageId: full.message_id || d.message_id || null },
        noAi: !!auto,
      })
    } catch (e: any) {
      console.error("[EMAIL IN] failed:", e?.message)
    }
  })
  return NextResponse.json({ ok: true })
}
