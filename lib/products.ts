import { formatMoney } from "./locale"
// Product model shared by the editor, the list and Torcia AI. Pure functions, no imports.

export type VariantOption = { name: string; values: string[] }
export type VariantRow = {
  key: string                       // e.g. "Red / M"
  options: Record<string, string>   // { Color: "Red", Size: "M" }
  price: number
  special_price?: number | null
  stock?: number | null
  sku?: string
  image?: string | null
  available?: boolean
}
export type ProductDetails = {
  images: string[]
  video_url?: string
  brand?: string
  attributes: { name: string; value: string }[]
  highlights: string[]
  special_price?: number | null
  special_price_until?: string | null
  sku?: string
  variant_options: VariantOption[]
  shipping?: { weight_kg?: number | null; length_cm?: number | null; width_cm?: number | null; height_cm?: number | null; dangerous?: boolean }
  warranty?: { type: "none" | "seller" | "brand"; period?: string }
  delivery_note?: string
}

export const EMPTY_DETAILS: ProductDetails = { images: [], attributes: [], highlights: [], variant_options: [] }

export function readDetails(p: any): ProductDetails {
  const d = (p?.details && typeof p.details === "object") ? p.details : {}
  return {
    ...EMPTY_DETAILS,
    ...d,
    images: Array.isArray(d.images) ? d.images.filter(Boolean) : p?.image_url ? [p.image_url] : [],
    attributes: Array.isArray(d.attributes) ? d.attributes : [],
    highlights: Array.isArray(d.highlights) ? d.highlights : [],
    variant_options: Array.isArray(d.variant_options) ? d.variant_options : [],
  }
}

const specialActive = (sp?: number | null, until?: string | null) =>
  sp != null && sp > 0 && (!until || new Date(until).getTime() > Date.now())

/** The price a customer pays right now (special price if it's running). */
export function effectivePrice(p: any): number {
  const d = readDetails(p)
  const rows: VariantRow[] = Array.isArray(p?.variants) && p?.has_variants ? p.variants : []
  if (rows.length) {
    const prices = rows.filter((r) => r.available !== false).map((r) => (specialActive(r.special_price, d.special_price_until) ? Number(r.special_price) : Number(r.price))).filter((n) => n > 0)
    if (prices.length) return Math.min(...prices)
  }
  return specialActive(d.special_price, d.special_price_until) ? Number(d.special_price) : Number(p?.price || 0)
}

/** Every variant combination for the given option groups (max 3 groups). */
export function combinations(options: VariantOption[]): Record<string, string>[] {
  const groups = options.filter((o) => o.name.trim() && o.values.length).slice(0, 3)
  if (!groups.length) return []
  return groups.reduce<Record<string, string>[]>((acc, g) => acc.flatMap((combo) => g.values.map((v) => ({ ...combo, [g.name]: v }))), [{}])
}
export const comboKey = (o: Record<string, string>) => Object.values(o).join(" / ")

/** One catalog line for Torcia AI's system prompt. */
export function productLineForAI(p: any, currency = "NPR"): string {
  const money = (n: unknown) => formatMoney(Number(n), currency)
  const d = readDetails(p)
  const tag = p.product_tag || p.item_code
  const price = effectivePrice(p)
  const regular = Number(p.price || 0)
  const priceText = price < regular ? `${money(price)} (sale, regular ${money(regular)}${d.special_price_until ? `, until ${String(d.special_price_until).slice(0, 10)}` : ""})` : money(price)
  const parts = [`- ${p.name}: ${priceText} [Tag: #${tag}] (${p.in_stock ? "In Stock" : "Out of Stock"})`]
  if (d.brand) parts.push(`Brand: ${d.brand}`)
  if (p.category) parts.push(`Category: ${p.category}`)
  if (d.attributes.length) parts.push(d.attributes.slice(0, 8).map((a) => `${a.name}: ${a.value}`).join("; "))
  if (d.highlights.length) parts.push(`Highlights: ${d.highlights.slice(0, 5).join(" | ")}`)
  const rows: VariantRow[] = p.has_variants && Array.isArray(p.variants) ? p.variants : []
  if (rows.length) {
    parts.push(`Options: ${rows.slice(0, 20).map((r) => `${r.key || comboKey(r.options || {})}${r.available === false || r.stock === 0 ? " (sold out)" : ""}${r.price && Number(r.price) !== regular ? ` ${money(r.special_price || r.price)}` : ""}`).join(", ")}`)
  }
  if (d.warranty && d.warranty.type !== "none") parts.push(`Warranty: ${d.warranty.type} ${d.warranty.period || ""}`.trim())
  if (d.delivery_note) parts.push(`Delivery: ${d.delivery_note}`)
  if (p.description) parts.push(String(p.description).slice(0, 300))
  return parts.join(" — ")
}

/** Content score like marketplace seller centres: what's still missing to make the listing convert. */
export function contentScore(input: { name: string; category: string; images: string[]; description: string; highlights: string[]; attributes: { name: string; value: string }[]; price: number; isDigital: boolean; weight?: number | null }) {
  const checks = [
    { key: "name", label: "Clear product name (10+ characters)", ok: input.name.trim().length >= 10, section: "basic" },
    { key: "category", label: "Category selected", ok: !!input.category.trim(), section: "basic" },
    { key: "images", label: "At least 3 photos", ok: input.images.length >= 3, section: "basic" },
    { key: "attributes", label: "2+ specifications (brand, material…)", ok: input.attributes.filter((a) => a.name && a.value).length >= 2, section: "specs" },
    { key: "price", label: "Price set", ok: input.price > 0, section: "price" },
    { key: "description", label: "Description of 100+ characters", ok: input.description.trim().length >= 100, section: "description" },
    { key: "highlights", label: "3+ highlights", ok: input.highlights.filter((h) => h.trim()).length >= 3, section: "description" },
    ...(input.isDigital ? [] : [{ key: "shipping", label: "Package weight for delivery", ok: !!input.weight && input.weight > 0, section: "shipping" }]),
  ]
  const score = Math.round((checks.filter((c) => c.ok).length / checks.length) * 100)
  return { score, checks, label: score >= 85 ? "Excellent" : score >= 60 ? "Good" : score >= 35 ? "Fair" : "Poor" }
}
