// Per-feature switches Torcia staff can turn off for one store (merchants.restrictions).
// Plain data, safe for client components and workers.

export const FEATURES = ["ai", "broadcasts", "payments", "channels"] as const
export type Feature = (typeof FEATURES)[number]
export const FEATURE_LABEL: Record<Feature, string> = {
  ai: "Torcia AI replies",
  broadcasts: "Broadcasts",
  payments: "Payment requests (QR)",
  channels: "Connecting channels",
}
/** Stored in merchants.restrictions: { ai: { off: true, reason: "...", at: "...", by: "..." }, ... } */
export type Restrictions = Partial<Record<Feature, { off: boolean; reason?: string | null; at?: string; by?: string }>>

export function readRestrictions(raw: unknown): Restrictions {
  const out: Restrictions = {}
  if (!raw || typeof raw !== "object") return out
  for (const f of FEATURES) {
    const v = (raw as any)[f]
    if (v && typeof v === "object" && v.off === true) out[f] = { off: true, reason: v.reason ?? null, at: v.at, by: v.by }
  }
  return out
}
