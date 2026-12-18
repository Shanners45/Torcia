// Business types, channels and countries shared by onboarding, settings, the sidebar and the AI.

/** One category per store, chosen at onboarding. "physical" is the legacy id for product stores. */
export const BUSINESS_TYPES = [
  { id: "clothing", label: "Clothing & fashion", hint: "Clothes, shoes, bags, accessories" },
  { id: "digital", label: "Digital products", hint: "Gift cards, top-ups, software, courses" },
  { id: "consultancy", label: "Consultancy & services", hint: "Agencies, education, clinics, salons" },
  { id: "hospitality", label: "Hotel & stays", hint: "Hotels, homestays, resorts, travel" },
  { id: "other", label: "Other", hint: "Any other shop or business" },
] as const
export type BusinessType = (typeof BUSINESS_TYPES)[number]["id"]

export const CHANNELS = [
  { id: "whatsapp", label: "WhatsApp", live: true },
  { id: "instagram", label: "Instagram", live: true },
  { id: "messenger", label: "Facebook Messenger", live: true },
  { id: "tiktok", label: "TikTok", live: false },
  { id: "email", label: "Email", live: true },
  { id: "website", label: "Website chat", live: false },
] as const

export const COUNTRIES: { name: string; currency: string }[] = [
  { name: "Nepal", currency: "NPR" }, { name: "India", currency: "INR" }, { name: "Bangladesh", currency: "BDT" },
  { name: "Sri Lanka", currency: "LKR" }, { name: "Pakistan", currency: "PKR" }, { name: "United Arab Emirates", currency: "AED" },
  { name: "Saudi Arabia", currency: "SAR" }, { name: "Qatar", currency: "QAR" }, { name: "Malaysia", currency: "MYR" },
  { name: "Singapore", currency: "SGD" }, { name: "Australia", currency: "AUD" }, { name: "United Kingdom", currency: "GBP" },
  { name: "United States", currency: "USD" }, { name: "Other", currency: "USD" },
]

/** Local QR rails (Fonepay / NepalPay) exist only in Nepal; elsewhere stores use their own QR or other methods. */
export const supportsLocalQr = (country?: string | null) => !country || country === "Nepal"

/** The store's category (first type). Legacy "physical" stores are treated as product stores. */
export function primaryCategory(types: string[]): BusinessType {
  for (const t of ["clothing", "digital", "hospitality", "consultancy", "other"] as const) if (types.includes(t)) return t
  return types.includes("physical") ? "clothing" : "other"
}

/** Types a merchant has, falling back to the legacy single category. */
export function merchantTypes(m: { business_types?: string[] | null; store_category?: string | null } | null | undefined): string[] {
  if (m?.business_types && m.business_types.length) return m.business_types
  return m?.store_category ? [m.store_category] : ["other"]
}

export const PRODUCT_TYPES = ["physical", "clothing", "digital", "other"]
export const sellsProducts = (types: string[]) => types.some((t) => PRODUCT_TYPES.includes(t))
export const sellsServices = (types: string[]) => types.some((t) => t === "consultancy" || t === "hospitality")
export const categoryLabel = (id: string) => BUSINESS_TYPES.find((t) => t.id === id)?.label || (id === "physical" ? "Products" : "Other")
