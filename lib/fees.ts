// Torcia's fee on payments confirmed through dynamic QR (Fonepay / NepalPay), by plan.
// The database (subscription_tiers.transaction_fee_pct) is the source of truth; these are the
// fallbacks used before that column exists. Fees are billed monthly, together with the plan.
// Plain data: safe for client components, API routes and workers.

export const FEE_PCT_FALLBACK: Record<string, number> = { starter: 2.5, plus: 1.5, pro: 0.5 }

/** Fee % for a plan row (or tier name). */
export function feePct(tier: { name?: string | null; transaction_fee_pct?: number | string | null } | string | null | undefined): number {
  if (!tier) return FEE_PCT_FALLBACK.starter
  if (typeof tier === "string") return FEE_PCT_FALLBACK[tier] ?? FEE_PCT_FALLBACK.starter
  const n = Number(tier.transaction_fee_pct)
  if (tier.transaction_fee_pct !== null && tier.transaction_fee_pct !== undefined && Number.isFinite(n)) return n
  return FEE_PCT_FALLBACK[tier.name || "starter"] ?? FEE_PCT_FALLBACK.starter
}

export const formatPct = (n: number) => `${Number(n.toFixed(2))}%`

/** Khalti can't take payments under Rs. 10; smaller fee balances roll over to the next bill. */
export const MIN_ONLINE_PAYMENT_NPR = 10
