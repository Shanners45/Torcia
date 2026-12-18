// A merchant's own static payment QR (eSewa, Khalti, Fonepay, bank QR…). Used whenever automatic
// QR isn't available (store not verified yet, or no Fonepay/NepalPay account). The customer pays,
// sends a screenshot, and the merchant confirms the payment by hand.
import { supabaseAdmin } from "@/lib/supabase/admin"
import { parseStoreProfile, type StaticQr } from "@/lib/store-settings"
import { formatMoney } from "@/lib/locale"

export const STATIC_QR_BUCKET = "payment-qr"
export const STATIC_QR_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }
export const STATIC_QR_MAX_BYTES = 2 * 1024 * 1024

let bucketReady = false
/** Creates the private bucket on first use (service role only; the browser never touches it). */
export async function ensureStaticQrBucket() {
  if (bucketReady) return
  const { data } = await supabaseAdmin.storage.getBucket(STATIC_QR_BUCKET)
  if (!data) {
    await supabaseAdmin.storage.createBucket(STATIC_QR_BUCKET, {
      public: false, fileSizeLimit: STATIC_QR_MAX_BYTES, allowedMimeTypes: Object.keys(STATIC_QR_TYPES),
    })
  }
  bucketReady = true
}

export async function getStaticQrConfig(merchantId: string): Promise<StaticQr | null> {
  const { data } = await supabaseAdmin.from("merchant_settings").select("ai_system_prompt").eq("merchant_id", merchantId).maybeSingle()
  const qr = parseStoreProfile(data?.ai_system_prompt).staticQr
  // The settings row is editable by the store's admins, so never trust a path outside their folder.
  if (!qr || !qr.path.startsWith(`${merchantId}/`) || qr.path.includes("..")) return null
  return qr
}

/** The QR image bytes, ready to send on WhatsApp. */
export async function loadStaticQr(merchantId: string): Promise<(StaticQr & { bytes: Buffer }) | null> {
  const qr = await getStaticQrConfig(merchantId)
  if (!qr) return null
  const { data, error } = await supabaseAdmin.storage.from(STATIC_QR_BUCKET).download(qr.path)
  if (error || !data) return null
  return { ...qr, bytes: Buffer.from(await data.arrayBuffer()) }
}

export const staticQrCaption = (qr: StaticQr, amount: number, orderId: string, extra?: string, currency = "NPR") =>
  `📱 Please pay ${formatMoney(amount, currency)}${qr.accountName ? ` to ${qr.accountName}` : ""}${qr.label ? ` (${qr.label})` : ""} using this QR.` +
  `${extra ? `\nFor: ${extra}` : ""}\nAfter paying, send a screenshot here. We'll confirm your order as soon as we see the payment.` +
  `${qr.note ? `\n${qr.note}` : ""}\nOrder #${orderId.substring(0, 8).toUpperCase()}`
