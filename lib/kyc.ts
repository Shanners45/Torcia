// Merchant access rules. Relative imports only (workers may use it).
//
//  - Every merchant (verified or not) can use the inbox, channels, Torcia AI and broadcasts.
//  - Automatic payment QR (Fonepay / NepalPay, confirmed with the bank) needs approved KYC.
//    Unverified merchants take payment with their own static QR and confirm it themselves.
//  - A suspended merchant can't do anything that reaches customers or money.
//  - Torcia staff can also switch off single features (AI, broadcasts, payments, channels) with a
//    reason the merchant sees; see merchants.restrictions.
import { supabaseAdmin } from "./supabase/admin"

import { FEATURES, FEATURE_LABEL, readRestrictions, type Feature } from "./features"
export { FEATURES, FEATURE_LABEL, readRestrictions, type Feature, type Restrictions } from "./features"

export type MerchantAccess = {
  /** Not suspended: inbox, channels, AI and broadcasts are allowed. */
  allowed: boolean
  /** KYC approved and not suspended: automatic Fonepay / NepalPay QR is allowed. */
  dynamicPayments: boolean
  kycStatus: string
  suspended: boolean
  /** Why `allowed` is false. */
  reason: string | null
  /** Why `dynamicPayments` is false. */
  paymentsReason: string | null
  /** Per-feature switches (true = allowed). All false when suspended. */
  features: Record<Feature, boolean>
  /** Why a feature is off, shown to the merchant. */
  featureReasons: Partial<Record<Feature, string>>
}

const ALL_ON: Record<Feature, boolean> = { ai: true, broadcasts: true, payments: true, channels: true }
const ALL_OFF: Record<Feature, boolean> = { ai: false, broadcasts: false, payments: false, channels: false }

const KYC_REASON: Record<string, string> = {
  not_submitted: "Automatic QR payments unlock after business verification (Account settings → Verification). Until then, use your static QR.",
  pending: "Your verification is being reviewed. Automatic QR payments unlock once it's approved; until then, use your static QR.",
  rejected: "Your verification wasn't approved, so automatic QR payments are off. See Account settings → Verification.",
  resubmit: "Torcia needs a few more verification details before automatic QR payments unlock. See Account settings → Verification.",
}

export async function getMerchantAccess(merchantId: string): Promise<MerchantAccess> {
  // select("*") so this keeps working before the restrictions column exists.
  const { data, error } = await supabaseAdmin.from("merchants").select("*").eq("id", merchantId).maybeSingle()
  if (error || !data) {
    const reason = error ? "Couldn't check your account status. Try again." : "Business not found."
    return { allowed: false, dynamicPayments: false, kycStatus: "unknown", suspended: false, reason, paymentsReason: reason, features: ALL_OFF, featureReasons: {} }
  }
  if (data.suspended_at) {
    const reason = `Your account is suspended${data.suspension_reason ? `: ${data.suspension_reason}` : ""}. Contact Torcia support.`
    return { allowed: false, dynamicPayments: false, kycStatus: data.kyc_status, suspended: true, reason, paymentsReason: reason, features: ALL_OFF, featureReasons: {} }
  }
  const restrictions = readRestrictions(data.restrictions)
  const features = { ...ALL_ON }
  const featureReasons: Partial<Record<Feature, string>> = {}
  for (const f of FEATURES) {
    if (restrictions[f]?.off) {
      features[f] = false
      featureReasons[f] = `${FEATURE_LABEL[f]} ${f === "ai" ? "are" : "is"} switched off by Torcia${restrictions[f]?.reason ? `: ${restrictions[f]!.reason}` : "."} Contact Torcia support from Help & support.`
    }
  }
  const approved = data.kyc_status === "approved"
  const paymentsOff = !features.payments
  return {
    allowed: true,
    dynamicPayments: approved && !paymentsOff,
    kycStatus: data.kyc_status,
    suspended: false,
    reason: null,
    paymentsReason: paymentsOff ? featureReasons.payments! : approved ? null : KYC_REASON[data.kyc_status] || KYC_REASON.not_submitted,
    features,
    featureReasons,
  }
}

/** Payment methods confirmed by a person rather than by the bank. */
export const MANUAL_PAYMENT_METHODS = ["static_qr", "cod", "cash", "bank_transfer"]
