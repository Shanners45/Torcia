// Sends messages to customers on any channel and records them in the inbox.
// Relative imports only: the BullMQ workers (run with tsx, no path aliases) use this module too.
import { supabaseAdmin } from "../supabase/admin"
import { openSecret } from "../secrets"
import { signMediaRefs, storeChatMedia } from "../media"

export type Channel = "whatsapp" | "messenger" | "instagram" | "email"
export const CHANNEL_LABEL: Record<Channel, string> = { whatsapp: "WhatsApp", messenger: "Messenger", instagram: "Instagram", email: "Email" }
export type SendResult = { ok: true; messageId?: string } | { ok: false; error: string; code?: number }

const GRAPH = "https://graph.facebook.com/v21.0"
const DAY_MS = 24 * 60 * 60 * 1000

type IntegrationRow = { platform: string; platform_id: string; access_token: string | null; business_account_id: string | null; is_active: boolean | null }

async function loadIntegration(merchantId: string, channel: Channel): Promise<IntegrationRow | null> {
  const { data } = await supabaseAdmin
    .from("integrations")
    .select("platform, platform_id, access_token, business_account_id, is_active")
    .eq("merchant_id", merchantId)
    .eq("platform", channel)
    .maybeSingle()
  return data && data.is_active !== false ? (data as IntegrationRow) : null
}

// ─── WhatsApp ────────────────────────────────────────────────────────────────

/** WhatsApp sender for a store. The .env test number is only ever used in local development. */
export async function getWhatsAppSender(merchantId: string) {
  const integration = await loadIntegration(merchantId, "whatsapp")
  const dev = process.env.NODE_ENV === "development"
  const envMatches = dev && process.env.WHATSAPP_PHONE_NUMBER_ID && (!integration || integration.platform_id === process.env.WHATSAPP_PHONE_NUMBER_ID)
  const accessToken = (envMatches && process.env.META_ACCESS_TOKEN) || openSecret(integration?.access_token)
  const phoneNumberId = integration?.platform_id || (dev ? process.env.WHATSAPP_PHONE_NUMBER_ID : undefined)
  return accessToken && phoneNumberId ? { accessToken, phoneNumberId } : null
}

export async function whatsappSend(merchantId: string, payload: Record<string, unknown>): Promise<SendResult> {
  const sender = await getWhatsAppSender(merchantId)
  if (!sender) return { ok: false, error: "WhatsApp is not connected for this store." }
  try {
    const res = await fetch(`${GRAPH}/${sender.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sender.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
      signal: AbortSignal.timeout(15_000),
    })
    const data = await res.json().catch(() => ({}))
    if (data.error) {
      // 131047 = outside the 24-hour customer service window (needs a template message)
      const msg = data.error.code === 131047
        ? "This customer hasn't messaged in the last 24 hours, so WhatsApp only allows approved template messages."
        : data.error.message || "WhatsApp rejected the message"
      return { ok: false, error: msg, code: data.error.code }
    }
    return { ok: true, messageId: data.messages?.[0]?.id }
  } catch (e: any) {
    return { ok: false, error: `Could not reach WhatsApp: ${e?.message || "network error"}` }
  }
}

async function whatsappUpload(merchantId: string, bytes: Buffer, mime: string): Promise<string | { error: string }> {
  const sender = await getWhatsAppSender(merchantId)
  if (!sender) return { error: "WhatsApp is not connected for this store." }
  try {
    const form = new FormData()
    form.append("messaging_product", "whatsapp")
    form.append("type", mime)
    form.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), `image.${mime.split("/")[1] || "png"}`)
    const up = await fetch(`${GRAPH}/${sender.phoneNumberId}/media`, {
      method: "POST", headers: { Authorization: `Bearer ${sender.accessToken}` }, body: form, signal: AbortSignal.timeout(20_000),
    })
    const data = await up.json().catch(() => ({}))
    return data.id || { error: data.error?.message || "WhatsApp rejected the image upload" }
  } catch (e: any) {
    return { error: `Could not reach WhatsApp: ${e?.message || "network error"}` }
  }
}

// ─── Messenger and Instagram (Meta Send API through the connected Facebook Page) ──

async function metaSend(merchantId: string, channel: "messenger" | "instagram", recipientId: string, message: Record<string, unknown>, humanAgent: boolean): Promise<SendResult> {
  const integration = await loadIntegration(merchantId, channel)
  const token = openSecret(integration?.access_token)
  // Messenger: platform_id is the Page. Instagram: platform_id is the IG account, business_account_id its Page.
  const pageId = channel === "messenger" ? integration?.platform_id : integration?.business_account_id
  if (!integration || !token || !pageId) return { ok: false, error: `${CHANNEL_LABEL[channel]} is not connected for this store.` }
  try {
    const res = await fetch(`${GRAPH}/${pageId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        recipient: { id: recipientId },
        message,
        // Meta allows replies within 24h of the customer's last message; a person may reply up to 7 days with HUMAN_AGENT.
        ...(humanAgent ? { messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" } : { messaging_type: "RESPONSE" }),
      }),
      signal: AbortSignal.timeout(15_000),
    })
    const data = await res.json().catch(() => ({}))
    if (data.error) {
      const outside = data.error.error_subcode === 2018278 || data.error.error_subcode === 2534022
      return {
        ok: false,
        error: outside
          ? `This customer last messaged too long ago. ${CHANNEL_LABEL[channel]} only allows replies within 24 hours (7 days for a person replying).`
          : data.error.message || `${CHANNEL_LABEL[channel]} rejected the message`,
        code: data.error.code,
      }
    }
    return { ok: true, messageId: data.message_id }
  } catch (e: any) {
    return { ok: false, error: `Could not reach ${CHANNEL_LABEL[channel]}: ${e?.message || "network error"}` }
  }
}

// ─── Email (store address on the inbox domain, sent through Resend) ──────────

export const inboxDomain = () => (process.env.INBOX_EMAIL_DOMAIN || "").trim().toLowerCase() || null
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!))

type EmailMeta = { subject?: string | null; inReplyTo?: string | null }

async function emailSend(merchantId: string, to: string, text: string, meta: EmailMeta, attachment?: { bytes: Buffer; mime: string; filename: string }): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY
  const domain = inboxDomain()
  const integration = await loadIntegration(merchantId, "email")
  if (!key || !domain || !integration) return { ok: false, error: "Email isn't set up for this store." }
  const { data: merchant } = await supabaseAdmin.from("merchants").select("business_name").eq("id", merchantId).maybeSingle()
  const name = String(merchant?.business_name || "Store").replace(/["<>]/g, "").slice(0, 60)
  const address = `${integration.platform_id}@${domain}`
  const subject = meta.subject ? (/^re:/i.test(meta.subject) ? meta.subject : `Re: ${meta.subject}`) : `Message from ${name}`
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${name} <${address}>`,
        to: [to],
        reply_to: address,
        subject: subject.slice(0, 200),
        text,
        html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#0f172a">${esc(text).replace(/\n/g, "<br>")}</div>`,
        ...(meta.inReplyTo ? { headers: { "In-Reply-To": meta.inReplyTo, References: meta.inReplyTo } } : {}),
        ...(attachment ? { attachments: [{ filename: attachment.filename, content: attachment.bytes.toString("base64") }] } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return { ok: false, error: data?.message || "The email couldn't be sent." }
    return { ok: true, messageId: data.id }
  } catch (e: any) {
    return { ok: false, error: `Could not reach the email service: ${e?.message || "network error"}` }
  }
}

// ─── Channel-neutral sending ─────────────────────────────────────────────────

export type SendTarget = { merchantId: string; channel: Channel; to: string; humanAgent?: boolean; email?: EmailMeta }

export async function sendText(t: SendTarget, text: string): Promise<SendResult> {
  if (!t.to) return { ok: false, error: "This customer has no address on this channel." }
  switch (t.channel) {
    case "whatsapp": return whatsappSend(t.merchantId, { to: t.to, type: "text", text: { body: text.slice(0, 4096) } })
    case "messenger": return metaSend(t.merchantId, "messenger", t.to, { text: text.slice(0, 2000) }, !!t.humanAgent)
    case "instagram": return metaSend(t.merchantId, "instagram", t.to, { text: text.slice(0, 1000) }, !!t.humanAgent)
    case "email": return emailSend(t.merchantId, t.to, text, t.email || {})
  }
}

/** Sends an image (e.g. a payment QR). Messenger/Instagram fetch it from a short-lived private link. */
export async function sendImage(t: SendTarget, bytes: Buffer, mime: string, caption?: string, storedRef?: string | null): Promise<SendResult> {
  if (!t.to) return { ok: false, error: "This customer has no address on this channel." }
  if (t.channel === "whatsapp") {
    const media = await whatsappUpload(t.merchantId, bytes, mime)
    if (typeof media !== "string") return { ok: false, error: media.error }
    return whatsappSend(t.merchantId, { to: t.to, type: "image", image: { id: media, ...(caption ? { caption: caption.slice(0, 1024) } : {}) } })
  }
  if (t.channel === "email") {
    return emailSend(t.merchantId, t.to, caption || "Please find the image attached.", t.email || {}, { bytes, mime, filename: `payment-qr.${mime.split("/")[1] || "png"}` })
  }
  const ref = storedRef || (await storeChatMedia(t.merchantId, bytes, mime))
  const url = ref ? (await signMediaRefs(t.merchantId, [ref], 3600))[ref] : null
  if (!url) return { ok: false, error: "Couldn't prepare the image." }
  const sent = await metaSend(t.merchantId, t.channel, t.to, { attachment: { type: "image", payload: { url, is_reusable: false } } }, !!t.humanAgent)
  if (sent.ok && caption) await sendText(t, caption)
  return sent
}

/** Sends an image by public https URL (manual replies with a product photo). */
export async function sendImageUrl(t: SendTarget, url: string, caption?: string): Promise<SendResult> {
  if (t.channel === "whatsapp") return whatsappSend(t.merchantId, { to: t.to, type: "image", image: { link: url, ...(caption ? { caption: caption.slice(0, 1024) } : {}) } })
  if (t.channel === "email") return emailSend(t.merchantId, t.to, `${caption || ""}\n\n${url}`.trim(), t.email || {})
  const sent = await metaSend(t.merchantId, t.channel, t.to, { attachment: { type: "image", payload: { url, is_reusable: false } } }, !!t.humanAgent)
  if (sent.ok && caption) await sendText(t, caption)
  return sent
}

// ─── Conversation-aware sending (what the inbox, AI and workers use) ─────────

export type ConversationTarget = SendTarget & { conversationId: string; contactId: string | null }

/** Resolves who and where to reply for a conversation. `fromHuman` enables Meta's 7-day human-agent window. */
export async function conversationTarget(conversationId: string, opts: { fromHuman?: boolean } = {}): Promise<ConversationTarget | null> {
  const { data: conv } = await supabaseAdmin
    .from("conversations")
    .select("*, contact:contacts(id, phone, email, platform_user_id)")
    .eq("id", conversationId)
    .maybeSingle()
  if (!conv) return null
  const contact = (conv as any).contact || {}
  const channel = (conv.platform === "gmail" ? "email" : conv.platform) as Channel
  const to = channel === "whatsapp" ? contact.phone || contact.platform_user_id
    : channel === "email" ? contact.email
    : contact.platform_user_id
  let humanAgent = false
  if (opts.fromHuman && (channel === "messenger" || channel === "instagram")) {
    const { data: last } = await supabaseAdmin.from("messages").select("created_at").eq("conversation_id", conversationId)
      .eq("sender_type", "customer").order("created_at", { ascending: false }).limit(1).maybeSingle()
    humanAgent = !last || Date.now() - new Date(last.created_at).getTime() > DAY_MS
  }
  const meta = ((conv as any).channel_meta || {}) as { subject?: string; last_message_id?: string }
  return {
    merchantId: conv.merchant_id, channel, to: to || "", humanAgent, conversationId, contactId: contact.id ?? conv.contact_id ?? null,
    email: channel === "email" ? { subject: meta.subject || null, inReplyTo: meta.last_message_id || null } : undefined,
  }
}

/**
 * Sends a text (and optionally an image) to a conversation's customer on its own channel and
 * records it in the inbox. Used by Torcia AI, the payment workers and order updates.
 */
export async function sendToConversation(input: {
  conversationId: string
  text: string
  isAi?: boolean
  fromHuman?: boolean
  senderId?: string | null
  image?: { bytes: Buffer; mime: string } | null
  imageUrl?: string | null
}): Promise<SendResult> {
  const target = await conversationTarget(input.conversationId, { fromHuman: input.fromHuman })
  if (!target) return { ok: false, error: "Conversation not found." }
  // Keep a private copy of sent images (e.g. payment QRs) so the inbox can show them.
  const storedRef = input.image ? await storeChatMedia(target.merchantId, input.image.bytes, input.image.mime) : null
  const result = input.image
    ? await sendImage(target, input.image.bytes, input.image.mime, input.text || undefined, storedRef)
    : input.imageUrl
      ? await sendImageUrl(target, input.imageUrl, input.text || undefined)
      : await sendText(target, input.text)
  if (!result.ok) return result
  const isImage = !!(input.image || input.imageUrl)
  await supabaseAdmin.from("messages").insert({
    conversation_id: input.conversationId,
    merchant_id: target.merchantId,
    contact_id: target.contactId,
    sender_type: "agent",
    sender_id: input.senderId ?? null,
    content: input.text,
    platform: target.channel,
    message_type: isImage ? "image" : "text",
    media_url: storedRef ?? input.imageUrl ?? null,
    media_type: isImage ? input.image?.mime || "image/jpeg" : null,
    is_ai_generated: input.isAi ?? false,
    platform_message_id: result.messageId ?? null,
  })
  await supabaseAdmin.from("conversations").update({
    last_message_preview: (isImage ? `📷 ${input.text}` : input.text).slice(0, 200),
    last_message_at: new Date().toISOString(),
  }).eq("id", input.conversationId)
  return result
}

/**
 * Order/payment updates from the server and workers: reply in the order's conversation when there
 * is one (any channel), otherwise fall back to WhatsApp by phone.
 */
export async function sendOrderUpdate(merchantId: string, customerPhone: string | null, conversationId: string | null, text: string): Promise<boolean> {
  try {
    if (conversationId) return (await sendToConversation({ conversationId, text })).ok
    if (!customerPhone) return false
    return (await sendText({ merchantId, channel: "whatsapp", to: customerPhone }, text)).ok
  } catch (e: any) {
    console.error("[SEND] Order update failed:", e?.message)
    return false
  }
}
