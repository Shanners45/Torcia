import { supabaseAdmin } from "@/lib/supabase/admin"
import { checkAndIncrementUsage } from "@/lib/usage"
import { enqueueAbandonedCartCheck, enqueuePaymentVerification } from "@/lib/queue"
import { generatePaymentQr, getCollectionCreds, newOrderPaymentRef, PROVIDER_LABEL, type PaymentProvider } from "./providers"
import { getMerchantAccess } from "@/lib/kyc"
import { checkMerchantLimit } from "@/lib/merchant-limits"
import { loadStaticQr, staticQrCaption } from "./static-qr"
import { storeLocale } from "@/lib/locale"
import { supportsLocalQr } from "@/lib/business"

export class PaymentSetupError extends Error {
  constructor(public code: "no_provider" | "limit" | "provider_failed" | "order_failed" | "not_verified" | "suspended" | "rate_limited" | "restricted", message: string) { super(message) }
}

export type OrderItem = { name: string; quantity: number; price: number; product_tag?: string | null; image_url?: string | null }

export type PaymentResult = {
  orderId: string
  /** "static_qr" = the merchant's own QR, confirmed by hand. Otherwise bank-verified automatically. */
  method: PaymentProvider | "static_qr"
  image: Buffer
  mime: string
  caption: string
}

/**
 * Creates the pending order and the payment QR to send, then (for automatic QR) schedules bank
 * verification. Verified stores with a Fonepay/NepalPay account get a one-time dynamic QR; everyone
 * else gets their own static QR, which the merchant confirms after checking their account.
 * The order is created before anything is sent, so every payment can always be matched.
 */
export async function createOrderPayment(input: {
  merchantId: string
  amount: number
  conversationId: string
  contactId: string | null
  customer: { name?: string | null; phone: string; address?: string | null }
  /** Channel the order came from (whatsapp, messenger, instagram, email). */
  channel?: string
  items: OrderItem[]
  notes: string
  countUsage?: boolean
  scheduleReminder?: boolean
}) {
  const access = await getMerchantAccess(input.merchantId)
  if (!access.allowed) throw new PaymentSetupError("suspended", access.reason || "This account is suspended.")
  if (!access.features.payments) throw new PaymentSetupError("restricted", access.featureReasons.payments || "Payment requests are switched off for this store.")
  const { data: store } = await supabaseAdmin.from("merchants").select("*").eq("id", input.merchantId).maybeSingle()
  const locale = storeLocale(store)
  if (!(await checkMerchantLimit(input.merchantId, "payment_qr_per_hour")).ok) {
    throw new PaymentSetupError("rate_limited", "Too many payment QRs this hour. Try again shortly.")
  }
  // Fonepay / NepalPay are NPR rails: only Nepal stores with approved KYC use them.
  const credsList = access.dynamicPayments && supportsLocalQr(locale.country) ? await getCollectionCreds(input.merchantId) : []
  const staticQr = credsList.length === 0 ? await loadStaticQr(input.merchantId) : null
  if (credsList.length === 0 && !staticQr) {
    throw new PaymentSetupError("no_provider", access.dynamicPayments
      ? "Connect Fonepay or NepalPay, or upload your payment QR, in Payments."
      : "Upload your payment QR in Payments so Torcia can send it to customers.")
  }

  if (input.countUsage !== false && !(await checkAndIncrementUsage(input.merchantId, "qr_generated"))) {
    throw new PaymentSetupError("limit", "You've used all automated orders in your plan this month. Upgrade in Billing to send more QRs.")
  }

  const first = input.items.find((i) => i.image_url) || input.items[0]
  const base = {
    merchant_id: input.merchantId,
    customer_name: input.customer.name || input.customer.phone,
    customer_phone: input.customer.phone,
    delivery_address: input.customer.address || null,
    platform: input.channel || "whatsapp",
    status: "pending_payment",
    amount: input.amount,
    currency: credsList.length ? "NPR" : locale.currency,
    items: input.items,
    product_tag: first?.product_tag || null,
    product_image_url: input.items.find((i) => i.image_url)?.image_url || null,
    conversation_id: input.conversationId,
    contact_id: input.contactId,
    payment_status: "pending",
  }

  // ── Static QR: no bank check; the merchant confirms after seeing the money. ──
  if (staticQr) {
    const { data: order, error } = await supabaseAdmin.from("orders").insert({
      ...base,
      payment_method: "static_qr",
      notes: `${input.notes}\nPaid by the store's own QR${staticQr.label ? ` (${staticQr.label})` : ""}. Check your account, then press "Confirm payment received".`,
    }).select("id").single()
    if (error || !order) {
      console.error("[PAYMENTS] order insert failed:", error?.message)
      throw new PaymentSetupError("order_failed", "Couldn't create the order. The QR was not sent.")
    }
    if (input.scheduleReminder !== false) {
      await enqueueAbandonedCartCheck({ orderId: order.id, merchantId: input.merchantId, customerPhone: input.customer.phone, conversationId: input.conversationId })
        .catch((e) => console.error("[QUEUE] reminder not scheduled:", e?.message))
    }
    return { orderId: order.id as string, method: "static_qr", image: staticQr.bytes, mime: staticQr.mime, caption: staticQrCaption(staticQr, input.amount, order.id, undefined, locale.currency) } satisfies PaymentResult
  }

  const reference = newOrderPaymentRef()
  let qr: Awaited<ReturnType<typeof generatePaymentQr>> | null = null
  let lastErr = ""
  for (const creds of credsList) {
    try {
      qr = await generatePaymentQr(creds, input.amount, reference)
      break
    } catch (e: any) {
      lastErr = `${PROVIDER_LABEL[creds.provider]}: ${e?.message}`
      console.error("[PAYMENTS] QR generation failed:", lastErr)
    }
  }
  if (!qr) throw new PaymentSetupError("provider_failed", `The payment provider couldn't create a QR right now. ${lastErr.includes("Login") ? "Check your payment login in Payments." : "Please try again in a minute."}`)

  const { data: order, error } = await supabaseAdmin.from("orders").insert({
    ...base,
    notes: `${input.notes}\n${PROVIDER_LABEL[qr.provider]} QR ref: ${qr.validationTraceId}`,
    payment_method: qr.provider,
    payment_qr_string: qr.qrString.substring(0, 200),
    qr_validation_trace_id: qr.validationTraceId,
  }).select("id").single()
  if (error || !order) {
    console.error("[PAYMENTS] order insert failed:", error?.message)
    throw new PaymentSetupError("order_failed", "Couldn't create the order. The QR was not sent.")
  }

  // Bank verification (every 15s for ~5 min). Credentials are NOT put in the job; the worker reads them.
  await enqueuePaymentVerification({ orderId: order.id, merchantId: input.merchantId, customerPhone: input.customer.phone, conversationId: input.conversationId })
    .catch((e) => console.error("[QUEUE] payment verification not scheduled:", e?.message))
  if (input.scheduleReminder !== false) {
    await enqueueAbandonedCartCheck({ orderId: order.id, merchantId: input.merchantId, customerPhone: input.customer.phone, conversationId: input.conversationId })
      .catch((e) => console.error("[QUEUE] reminder not scheduled:", e?.message))
  }

  return { orderId: order.id as string, method: qr.provider, image: qr.png, mime: "image/png", caption: qrCaption(qr.provider, input.amount, order.id) } satisfies PaymentResult
}

export const qrCaption = (provider: PaymentProvider, amount: number, orderId: string, extra?: string) =>
  `📱 Scan to pay Rs. ${amount.toLocaleString("en-IN")} with any bank or wallet app (${PROVIDER_LABEL[provider]} QR, valid 5 minutes).${extra ? `\nFor: ${extra}` : ""}\nOrder #${orderId.substring(0, 8).toUpperCase()}`
