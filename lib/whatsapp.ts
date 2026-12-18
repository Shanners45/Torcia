// WhatsApp helpers. Sending lives in lib/channels/send.ts (shared by every channel and the workers);
// these wrappers keep the older call sites working.
import { getWhatsAppSender, sendImage, sendImageUrl, sendText, sendToConversation, whatsappSend, type SendResult } from "./channels/send"

export { getWhatsAppSender }

export const sendWhatsAppText = (merchantId: string, to: string, text: string): Promise<SendResult> =>
  sendText({ merchantId, channel: "whatsapp", to }, text)

export const sendWhatsAppImage = (merchantId: string, to: string, imageUrl: string, caption?: string): Promise<SendResult> =>
  sendImageUrl({ merchantId, channel: "whatsapp", to }, imageUrl, caption)

export const sendWhatsAppPng = (merchantId: string, to: string, png: Buffer, caption?: string, mime = "image/png"): Promise<SendResult> =>
  sendImage({ merchantId, channel: "whatsapp", to }, png, mime, caption)

/** Sends a text to a conversation's customer on its own channel (WhatsApp, Messenger, Instagram, email) and records it. */
export async function notifyConversation(input: {
  merchantId: string
  conversationId: string | null
  contactId?: string | null
  phone: string | null
  text: string
  isAi?: boolean
}): Promise<SendResult> {
  if (input.conversationId) return sendToConversation({ conversationId: input.conversationId, text: input.text, isAi: input.isAi })
  if (!input.phone) return { ok: false, error: "Customer has no phone number." }
  return sendWhatsAppText(input.merchantId, input.phone, input.text)
}

/** NepalPay returns the QR as a base64 PNG, sometimes with a data: prefix and line breaks. */
export function qrStringToPng(qrString: string): Buffer {
  const b64 = (qrString.startsWith("data:") ? qrString.split(",")[1] : qrString).replace(/\s+/g, "")
  return Buffer.from(b64, "base64")
}

/** Sends an approved WhatsApp template (needed outside the 24-hour window, e.g. broadcasts). */
export async function sendWhatsAppTemplate(
  merchantId: string, to: string, templateName: string, language: string, bodyParams: string[] = [],
): Promise<SendResult> {
  return whatsappSend(merchantId, {
    to: String(to).replace(/[^0-9]/g, ""),
    type: "template",
    template: {
      name: templateName,
      language: { code: language },
      ...(bodyParams.length ? { components: [{ type: "body", parameters: bodyParams.map((text) => ({ type: "text", text: text.slice(0, 60) })) }] } : {}),
    },
  })
}
