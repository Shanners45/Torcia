import { NextResponse, after } from "next/server"
import crypto from "crypto"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { openSecret } from "@/lib/secrets"
import { storeChatMedia } from "@/lib/media"
import { handleInbound, type InboundMessage } from "@/lib/channels/inbound"
import type { Channel } from "@/lib/channels/send"

export const runtime = "nodejs"

/**
 * One webhook for every Meta channel (set in the Meta app as https://<domain>/api/webhook/meta;
 * /api/webhook/whatsapp is kept as an alias):
 *  - object "whatsapp_business_account": WhatsApp Cloud API messages
 *  - object "page": Messenger messages to a connected Facebook Page
 *  - object "instagram": Instagram DMs to a connected professional account
 * Every request must carry Meta's X-Hub-Signature-256 for our app secret. We answer 200 at once and
 * process messages after the response, so Meta never times out and retries.
 */
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams
  const expected = process.env.META_VERIFY_TOKEN || (process.env.NODE_ENV === "development" ? "torcia_dev_verify_token" : "")
  if (!expected) return new NextResponse("Not configured", { status: 503 })
  if (p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === expected) return new NextResponse(p.get("hub.challenge"), { status: 200 })
  return new NextResponse("Forbidden", { status: 403 })
}

function validSignature(raw: string, header: string | null) {
  const secret = process.env.META_APP_SECRET
  if (!secret || !header) return false
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(raw, "utf8").digest("hex")
  const a = Buffer.from(header), b = Buffer.from(expected)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

/** Records the event id; false if we've already seen it (Meta retries deliveries). */
async function firstTime(eventId: string, source: string) {
  if (!eventId) return true
  const { data } = await supabaseAdmin.from("webhook_events").select("id").eq("event_id", eventId).eq("source", source).maybeSingle()
  if (data) return false
  const { error } = await supabaseAdmin.from("webhook_events").insert({ event_id: eventId, source, payload: {} })
  return !error || error.code !== "23505"
}

async function integrationFor(platform: Channel, platformId: string) {
  const { data } = await supabaseAdmin.from("integrations").select("merchant_id, access_token, business_account_id, is_active")
    .eq("platform", platform).eq("platform_id", platformId).maybeSingle()
  return data && data.is_active !== false ? data : null
}

async function downloadToBase64(url: string, token?: string | null): Promise<{ base64: string; mime: string } | null> {
  try {
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : undefined, signal: AbortSignal.timeout(15_000) })
    if (!res.ok) return null
    const mime = (res.headers.get("content-type") || "image/jpeg").split(";")[0]
    if (!mime.startsWith("image/")) return null
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > 10 * 1024 * 1024) return null
    return { base64: buf.toString("base64"), mime }
  } catch { return null }
}

// ─── WhatsApp ────────────────────────────────────────────────────────────────
async function whatsappEvents(body: any): Promise<InboundMessage[]> {
  const out: InboundMessage[] = []
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value || {}
      const phoneNumberId = value.metadata?.phone_number_id
      for (const message of value.messages || []) {
        if (message.type !== "text" && message.type !== "image") continue
        if (!(await firstTime(message.id, "whatsapp"))) continue
        const integration = phoneNumberId ? await integrationFor("whatsapp", phoneNumberId) : null
        if (!integration) { console.warn("[META] WhatsApp message for an unknown number"); continue }
        const dev = process.env.NODE_ENV === "development" && process.env.WHATSAPP_PHONE_NUMBER_ID === phoneNumberId
        const token = (dev && process.env.META_ACCESS_TOKEN) || openSecret(integration.access_token)
        const contactInfo = (value.contacts || []).find((c: any) => c.wa_id === message.from) || value.contacts?.[0]
        out.push({
          channel: "whatsapp",
          merchantId: integration.merchant_id,
          from: message.from,
          name: contactInfo?.profile?.name || null,
          text: message.type === "text" ? message.text?.body || "" : message.image?.caption || "",
          platformMessageId: message.id,
          // Image bytes are fetched in the background step (needs the media API).
          ...(message.type === "image" && message.image?.id && token ? { _whatsappMedia: { id: message.image.id, token } } : {}),
        } as InboundMessage)
      }
    }
  }
  return out
}

async function loadWhatsAppImage(m: InboundMessage & { _whatsappMedia?: { id: string; token: string } }) {
  if (!m._whatsappMedia) return m
  try {
    const { downloadWhatsAppMedia } = await import("@/lib/vision-ai")
    const base64 = await downloadWhatsAppMedia(m._whatsappMedia.id, m._whatsappMedia.token)
    if (base64) {
      const mime = "image/jpeg"
      m.image = { base64, mime }
      m.mediaRef = await storeChatMedia(m.merchantId, Buffer.from(base64, "base64"), mime)
    }
  } catch (e: any) {
    console.error("[META] WhatsApp image download failed:", e?.message)
  }
  delete m._whatsappMedia
  return m
}

// ─── Messenger and Instagram ─────────────────────────────────────────────────
async function messagingEvents(body: any, channel: "messenger" | "instagram"): Promise<InboundMessage[]> {
  const out: InboundMessage[] = []
  for (const entry of body.entry || []) {
    const integration = await integrationFor(channel, String(entry.id))
    for (const ev of entry.messaging || []) {
      const msg = ev.message
      if (!msg || msg.is_echo || msg.is_deleted) continue // echoes are our own replies
      if (!integration) { console.warn(`[META] ${channel} message for an unconnected account`); break }
      if (!(await firstTime(msg.mid, channel))) continue
      const token = openSecret(integration.access_token)
      const senderId = String(ev.sender?.id || "")
      const imageUrl = (msg.attachments || []).find((a: any) => a.type === "image")?.payload?.url
      out.push({
        channel,
        merchantId: integration.merchant_id,
        from: senderId,
        text: msg.text || "",
        platformMessageId: msg.mid,
        resolveName: async () => {
          if (!token) return null
          const fields = channel === "instagram" ? "name,username" : "first_name,last_name"
          const res = await fetch(`https://graph.facebook.com/v21.0/${senderId}?fields=${fields}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8_000) })
          const p = await res.json().catch(() => ({}))
          return channel === "instagram" ? p.name || (p.username ? `@${p.username}` : null) : [p.first_name, p.last_name].filter(Boolean).join(" ") || null
        },
        ...(imageUrl ? { _imageUrl: imageUrl } : {}),
      } as InboundMessage)
    }
  }
  return out
}

async function loadAttachment(m: InboundMessage & { _imageUrl?: string }) {
  if (!m._imageUrl) return m
  const img = await downloadToBase64(m._imageUrl)
  if (img) {
    m.image = img
    m.mediaRef = await storeChatMedia(m.merchantId, Buffer.from(img.base64, "base64"), img.mime)
  }
  delete m._imageUrl
  return m
}

export async function POST(request: Request) {
  const raw = await request.text()
  if (!process.env.META_APP_SECRET) {
    console.error("[META] META_APP_SECRET is not set; rejecting webhook")
    return new NextResponse("Not configured", { status: 503 })
  }
  if (!validSignature(raw, request.headers.get("x-hub-signature-256"))) return new NextResponse("Invalid signature", { status: 401 })

  let body: any
  try { body = JSON.parse(raw) } catch { return new NextResponse("Bad JSON", { status: 400 }) }

  let events: InboundMessage[] = []
  try {
    if (body.object === "whatsapp_business_account") events = await whatsappEvents(body)
    else if (body.object === "page") events = await messagingEvents(body, "messenger")
    else if (body.object === "instagram") events = await messagingEvents(body, "instagram")
  } catch (e: any) {
    console.error("[META] parse failed:", e?.message)
    return new NextResponse("Error", { status: 500 }) // Meta will retry
  }

  if (events.length) {
    after(async () => {
      for (const ev of events) {
        const ready = ev.channel === "whatsapp" ? await loadWhatsAppImage(ev as any) : await loadAttachment(ev as any)
        await handleInbound(ready)
      }
    })
  }
  return new NextResponse("EVENT_RECEIVED", { status: 200 })
}
