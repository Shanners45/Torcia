// Store profile + automation settings, stored as JSON in merchant_settings.ai_system_prompt.
// Pure functions with no imports so the dashboard, API routes and workers can all use them.

export type Automations = {
  /** Remind customers once if they didn't pay their QR. */
  paymentReminder: boolean
  /** Message customers on every order status change by default (paid, packing, shipped...). */
  orderUpdates: boolean
  /** Words that make the AI hand the chat to a person immediately. */
  handoffKeywords: string[]
  /** When Torcia AI is switched off: send this reply (at most once every 12h per chat). Empty = no reply. */
  awayMessage: string
}

export type StoreProfile = {
  businessCategory: string
  /** What the business is and does, in the owner's words. */
  about: string
  /** Address, area served, or "online only". */
  location: string
  /** Clothing: sizes and fit. */
  sizeGuide: string
  /** Hotels: check-in / check-out times. */
  checkInOut: string
  /** Hotels: facilities. */
  amenities: string
  days: string
  hours: string
  delivery: string
  deliveryTime: string
  payments: string[]
  codEnabled: boolean
  returnPolicy: string
  extra: string
  /** Service / consultancy businesses */
  services: string
  fees: string
  bookingProcess: string
  /** The merchant's own payment QR (used when automatic QR isn't available). Stored privately. */
  staticQr: StaticQr | null
  /** Business types and channels chosen at onboarding. */
  businessTypes: string[]
  plannedChannels: string[]
  automations: Automations
}

export type StaticQr = { path: string; mime: string; label: string; accountName: string; note: string }

export const DEFAULT_AUTOMATIONS: Automations = {
  paymentReminder: true,
  orderUpdates: true,
  handoffKeywords: ["human", "agent", "manager", "complaint", "refund"],
  awayMessage: "Namaste! 🙏 Thanks for your message. Our team will reply as soon as we're back.",
}

export const DEFAULT_PROFILE: StoreProfile = {
  businessCategory: "", about: "", location: "", sizeGuide: "", checkInOut: "", amenities: "", days: "", hours: "", delivery: "", deliveryTime: "", payments: [],
  codEnabled: false, returnPolicy: "", extra: "", services: "", fees: "", bookingProcess: "", staticQr: null, businessTypes: [], plannedChannels: [], automations: DEFAULT_AUTOMATIONS,
}

export function parseStoreProfile(raw: string | null | undefined): StoreProfile {
  if (!raw) return { ...DEFAULT_PROFILE, automations: { ...DEFAULT_AUTOMATIONS } }
  let parsed: any
  try {
    parsed = JSON.parse(raw.replace(/\r/g, ""))
  } catch {
    // Legacy: plain-text instructions.
    return { ...DEFAULT_PROFILE, extra: raw, automations: { ...DEFAULT_AUTOMATIONS } }
  }
  const a = parsed?.automations || {}
  const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "")
  return {
    businessCategory: str(parsed.businessCategory, 80),
    about: str(parsed.about, 2000),
    location: str(parsed.location, 300),
    sizeGuide: str(parsed.sizeGuide, 1500),
    checkInOut: str(parsed.checkInOut, 200),
    amenities: str(parsed.amenities, 1500),
    days: str(parsed.days, 80),
    hours: str(parsed.hours, 80),
    delivery: str(parsed.delivery, 500),
    deliveryTime: str(parsed.deliveryTime, 80),
    payments: Array.isArray(parsed.payments) ? parsed.payments.map(String).slice(0, 10)
      : typeof parsed.payments === "string" ? parsed.payments.split(",").map((s: string) => s.trim()).filter(Boolean) : [],
    codEnabled: !!parsed.codEnabled,
    returnPolicy: str(parsed.returnPolicy, 300),
    extra: str(parsed.extra, 4000),
    services: str(parsed.services, 4000),
    fees: str(parsed.fees, 1000),
    bookingProcess: str(parsed.bookingProcess, 1000),
    staticQr: parsed.staticQr && typeof parsed.staticQr.path === "string" ? {
      path: str(parsed.staticQr.path, 200), mime: str(parsed.staticQr.mime, 40) || "image/png", label: str(parsed.staticQr.label, 60),
      accountName: str(parsed.staticQr.accountName, 100), note: str(parsed.staticQr.note, 300),
    } : null,
    businessTypes: Array.isArray(parsed.businessTypes) ? parsed.businessTypes.map(String).slice(0, 10) : [],
    plannedChannels: Array.isArray(parsed.plannedChannels) ? parsed.plannedChannels.map(String).slice(0, 10) : [],
    automations: {
      paymentReminder: a.paymentReminder !== false,
      orderUpdates: a.orderUpdates !== false,
      handoffKeywords: Array.isArray(a.handoffKeywords) ? a.handoffKeywords.map((k: unknown) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 30) : DEFAULT_AUTOMATIONS.handoffKeywords,
      awayMessage: typeof a.awayMessage === "string" ? a.awayMessage.slice(0, 1000) : DEFAULT_AUTOMATIONS.awayMessage,
    },
  }
}

export const serializeStoreProfile = (p: StoreProfile) => JSON.stringify(p)

/** True if the customer's message asks for a person (whole-word match on the handoff keywords). */
export function wantsHuman(text: string, keywords: string[]) {
  const t = ` ${String(text || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ")} `
  return keywords.some((k) => k && t.includes(` ${k.toLowerCase()} `))
}
