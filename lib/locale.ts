// Store locale: each store has its own country, currency and timezone. Relative imports only.
//
// Server code (AI replies, emails, PDFs) always passes the store's locale explicitly.
// In the dashboard, MerchantProvider calls setActiveLocale() once the store loads, so the shared
// formatters (formatMoney, formatDate, ...) follow the signed-in store without threading props.

export type StoreLocale = { country: string; currency: string; timezone: string; locale: string }

export const COUNTRY_LOCALE: Record<string, { currency: string; timezone: string; locale: string }> = {
  Nepal: { currency: "NPR", timezone: "Asia/Kathmandu", locale: "en-IN" },
  India: { currency: "INR", timezone: "Asia/Kolkata", locale: "en-IN" },
  Bangladesh: { currency: "BDT", timezone: "Asia/Dhaka", locale: "en-IN" },
  "Sri Lanka": { currency: "LKR", timezone: "Asia/Colombo", locale: "en-IN" },
  Pakistan: { currency: "PKR", timezone: "Asia/Karachi", locale: "en-IN" },
  "United Arab Emirates": { currency: "AED", timezone: "Asia/Dubai", locale: "en-AE" },
  "Saudi Arabia": { currency: "SAR", timezone: "Asia/Riyadh", locale: "en-US" },
  Qatar: { currency: "QAR", timezone: "Asia/Qatar", locale: "en-US" },
  Malaysia: { currency: "MYR", timezone: "Asia/Kuala_Lumpur", locale: "en-MY" },
  Singapore: { currency: "SGD", timezone: "Asia/Singapore", locale: "en-SG" },
  Australia: { currency: "AUD", timezone: "Australia/Sydney", locale: "en-AU" },
  "United Kingdom": { currency: "GBP", timezone: "Europe/London", locale: "en-GB" },
  "United States": { currency: "USD", timezone: "America/New_York", locale: "en-US" },
  Other: { currency: "USD", timezone: "UTC", locale: "en-US" },
}

export const CURRENCIES = Array.from(new Set(Object.values(COUNTRY_LOCALE).map((c) => c.currency).concat(["EUR", "CAD"]))).sort()

export const TIMEZONES = Array.from(new Set(Object.values(COUNTRY_LOCALE).map((c) => c.timezone).concat([
  "Europe/Paris", "Europe/Berlin", "America/Chicago", "America/Los_Angeles", "America/Toronto", "Asia/Tokyo", "Asia/Hong_Kong", "Asia/Bangkok", "Africa/Nairobi", "Africa/Lagos",
]))).sort()

const DEFAULT: StoreLocale = { country: "Nepal", ...COUNTRY_LOCALE.Nepal }

const validTz = (tz?: string | null) => {
  if (!tz) return false
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true } catch { return false }
}

/** The locale of a store row (country, currency and timezone columns, with country defaults). */
export function storeLocale(m: { country?: string | null; currency?: string | null; timezone?: string | null } | null | undefined): StoreLocale {
  const country = m?.country && COUNTRY_LOCALE[m.country] ? m.country : m?.country || DEFAULT.country
  const base = COUNTRY_LOCALE[country] || COUNTRY_LOCALE.Other
  return {
    country,
    currency: (m?.currency || base.currency).toUpperCase(),
    timezone: validTz(m?.timezone) ? (m!.timezone as string) : base.timezone,
    locale: base.locale,
  }
}

let active: StoreLocale = DEFAULT
/** Dashboard only: set by MerchantProvider when the store loads. */
export function setActiveLocale(l: StoreLocale) { active = l }
export const activeLocale = () => active

/** Money in the store's currency. Rupee currencies keep the familiar "Rs." prefix. */
export function formatMoney(amount: number | string | null | undefined, currency: string = active.currency, locale: string = active.locale): string {
  const n = Number(amount || 0)
  const cur = (currency || "NPR").toUpperCase()
  if (cur === "NPR" || cur === "PKR" || cur === "LKR") return `Rs. ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: cur, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n)
  } catch {
    return `${cur} ${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
  }
}

/** Short currency label for inputs ("Rs.", "$", "AED"). */
export function currencyLabel(currency: string = active.currency): string {
  const cur = (currency || "NPR").toUpperCase()
  if (cur === "NPR" || cur === "PKR" || cur === "LKR") return "Rs."
  try {
    const part = new Intl.NumberFormat("en-US", { style: "currency", currency: cur, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((p) => p.type === "currency")
    return part?.value || cur
  } catch { return cur }
}

const asDate = (v: string | Date) => {
  if (v instanceof Date) return v
  // Timestamps without a zone are stored in UTC.
  return new Date(!v.includes("Z") && !/[+-]\d\d:?\d\d$/.test(v) ? `${v}Z` : v)
}

export function formatInZone(v: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions, timezone: string = active.timezone): string {
  if (!v) return ""
  const d = asDate(v)
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleString("en-US", { timeZone: timezone, ...opts })
}

/** Short zone name for labels, e.g. "GMT+5:45" or "GST". */
export function zoneLabel(timezone: string = active.timezone): string {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value || timezone
  } catch { return timezone }
}
