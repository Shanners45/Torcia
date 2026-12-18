// Merchant payment collection (NepalPay NQR and Fonepay dynamic QR) through the payment proxy.
// Relative imports only: the BullMQ workers (run with tsx) import this file too.
import crypto from "crypto"
import QRCode from "qrcode"
import { callPaymentProxy } from "../payment-proxy"
import { supabaseAdmin } from "../supabase/admin"
import { decrypt } from "../crypto"

export type PaymentProvider = "nepalpay" | "fonepay"
export const PAYMENT_PROVIDERS: PaymentProvider[] = ["nepalpay", "fonepay"]
export const PROVIDER_LABEL: Record<PaymentProvider, string> = { nepalpay: "NepalPay", fonepay: "Fonepay" }

export type ProviderCreds = { provider: PaymentProvider; username: string; password: string }

/**
 * The provider a store collects with: its active, connected credentials. When both are set up,
 * the store's preferred provider wins (falls back to the first that works).
 */
export async function getCollectionCreds(merchantId: string, preferred?: PaymentProvider | null): Promise<ProviderCreds[]> {
  const { data } = await supabaseAdmin
    .from("payment_credentials")
    .select("provider, encrypted_username, encrypted_password, is_active, is_connected")
    .eq("merchant_id", merchantId)
    .in("provider", PAYMENT_PROVIDERS)
  const usable = (data || []).filter((c) => c.is_active && c.encrypted_username && c.encrypted_password)
  usable.sort((a, b) => (a.provider === preferred ? -1 : b.provider === preferred ? 1 : PAYMENT_PROVIDERS.indexOf(a.provider) - PAYMENT_PROVIDERS.indexOf(b.provider)))
  const out: ProviderCreds[] = []
  for (const c of usable) {
    try {
      out.push({ provider: c.provider as PaymentProvider, username: decrypt(c.encrypted_username!), password: decrypt(c.encrypted_password!) })
    } catch {
      console.error(`[PAYMENTS] Could not decrypt ${c.provider} credentials for merchant ${merchantId.slice(0, 8)}`)
    }
  }
  return out
}

export async function getProviderCreds(merchantId: string, provider: PaymentProvider): Promise<ProviderCreds | null> {
  const { data: c } = await supabaseAdmin
    .from("payment_credentials")
    .select("encrypted_username, encrypted_password")
    .eq("merchant_id", merchantId)
    .eq("provider", provider)
    .maybeSingle()
  if (!c?.encrypted_username || !c.encrypted_password) return null
  try {
    return { provider, username: decrypt(c.encrypted_username), password: decrypt(c.encrypted_password) }
  } catch {
    return null
  }
}

/** Short bill reference for the QR (Fonepay limits bill IDs to 20 characters). */
export const newOrderPaymentRef = () => `TO${crypto.randomBytes(4).toString("hex").toUpperCase()}`

export type GeneratedQr = { provider: PaymentProvider; qrString: string; validationTraceId: string; png: Buffer }

/** Creates a payment QR and renders it as a PNG ready to send on WhatsApp. */
export async function generatePaymentQr(creds: ProviderCreds, amount: number, reference: string): Promise<GeneratedQr> {
  const amt = Math.round(Number(amount))
  if (!Number.isFinite(amt) || amt <= 0 || amt > 10_000_000) throw new Error("Invalid amount")

  if (creds.provider === "nepalpay") {
    const data = await callPaymentProxy("/api/nepalpay/trigger-qr", { username: creds.username, password: creds.password, amount: amt, remarks: reference }, 35_000)
    if (!data.success || !data.qrString) throw new Error(data.message || "NepalPay QR generation failed")
    const qr = String(data.qrString)
    return { provider: "nepalpay", qrString: qr, validationTraceId: String(data.validationTraceId), png: await renderQr(qr) }
  }

  const data = await callPaymentProxy("/api/fonepay/trigger-qr", {
    username: creds.username, password: creds.password, amount: amt, remarks: reference, transactionId: reference,
  }, 35_000)
  if (!data.success || !data.qrString) throw new Error(data.message || "Fonepay QR generation failed")
  const qr = String(data.qrString)
  return { provider: "fonepay", qrString: qr, validationTraceId: String(data.validationTraceId || reference), png: await renderQr(qr) }
}

/**
 * NepalPay sometimes returns a base64 PNG; Fonepay (and NepalPay NQR) return the EMV payload text.
 * Either way, return a crisp PNG.
 */
async function renderQr(qr: string): Promise<Buffer> {
  const maybeB64 = qr.startsWith("data:image") ? qr.split(",")[1] : qr
  if (/^[A-Za-z0-9+/=\s]{200,}$/.test(maybeB64) && !/^0002/.test(qr)) {
    const buf = Buffer.from(maybeB64.replace(/\s+/g, ""), "base64")
    if (buf.subarray(0, 4).toString("hex") === "89504e47") return buf // real PNG
  }
  return QRCode.toBuffer(qr, { type: "png", errorCorrectionLevel: "M", margin: 2, width: 640 })
}

export type VerifyOutcome =
  | { status: "paid"; txnId: string; paidAmount: number | null }
  | { status: "pending" }
  | { status: "review"; reason: string }
  | { status: "error"; message: string }

/**
 * Asks the bank whether a QR was paid. Only an exact match on the QR's own trace / bill ID with
 * at least the expected amount counts as paid. Ambiguous matches come back as "review".
 */
export async function verifyPaymentQr(
  creds: ProviderCreds, input: { traceId: string; amount: number; createdAt?: string | null },
): Promise<VerifyOutcome> {
  const path = creds.provider === "nepalpay" ? "/api/nepalpay/verify-transaction" : "/api/fonepay/verify-transaction"
  const r = await callPaymentProxy<{ needsReview?: boolean; data?: { status?: string; txnId?: string; bankTxnId?: string; paidAmount?: string | number } }>(path, {
    username: creds.username, password: creds.password,
    nqrTxnId: input.traceId, remarks: input.traceId, amount: Math.round(Number(input.amount)),
    orderCreatedAt: input.createdAt || undefined,
  }, 20_000)
  if (r.success && r.data?.status === "SUCCESS") {
    const paid = r.data.paidAmount == null ? null : Number(String(r.data.paidAmount).replace(/,/g, ""))
    if (paid !== null && Number.isFinite(paid) && paid < Math.round(Number(input.amount))) return { status: "review", reason: `Underpaid: Rs. ${paid}` }
    return { status: "paid", txnId: String(r.data.bankTxnId || r.data.txnId || input.traceId), paidAmount: paid }
  }
  if (r.needsReview) return { status: "review", reason: r.message || "Possible payment needs manual check" }
  if (r.success === false && /unreachable|not configured|Login failed|Internal server error/i.test(r.message || "")) return { status: "error", message: r.message || "Payment service error" }
  return { status: "pending" }
}
