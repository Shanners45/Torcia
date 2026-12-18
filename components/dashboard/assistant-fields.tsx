"use client"

// The business details Torcia AI needs to answer customers, asked differently for each category.
// Used by onboarding (step 3) and the Torcia AI page.
// Products, prices and stock are NOT asked for here: Torcia AI reads them straight from the Products table.
import { CheckSquare, Package, Square } from "lucide-react"
import { cn } from "@/lib/utils"
import type { StoreProfile } from "@/lib/store-settings"

type Setter = <K extends keyof StoreProfile>(k: K, v: StoreProfile[K]) => void
type Field =
  | { key: keyof StoreProfile; kind: "text" | "area"; label: string; placeholder?: string; max: number; rows?: number; wide?: boolean; hint?: string }
  | { key: keyof StoreProfile; kind: "select"; label: string; options: string[]; max?: number; wide?: boolean; hint?: string }
  | { key: "payments"; kind: "payments"; label: string; wide?: boolean }
  | { key: "codEnabled"; kind: "toggle"; label: string; hint: string; wide?: boolean }
  | { key: "hours"; kind: "hours"; label: string; wide?: boolean }

const PAYMENT_OPTIONS = ["QR payment", "eSewa", "Khalti", "Bank transfer", "Cash on delivery", "Card"]

const ABOUT = (placeholder: string): Field => ({ key: "about", kind: "area", label: "About your business", placeholder, max: 2000, rows: 3, wide: true, hint: "Two or three lines the AI can use to introduce you." })
const LOCATION = (placeholder: string): Field => ({ key: "location", kind: "text", label: "Location", placeholder, max: 300 })
const HOURS: Field = { key: "hours", kind: "hours", label: "Opening days & hours" }
const PAYMENTS: Field = { key: "payments", kind: "payments", label: "Payment methods customers can use", wide: true }
const EXTRA: Field = { key: "extra", kind: "area", label: "Anything else the AI should know", placeholder: "Tone of voice, current offers, things the AI must never promise…", max: 4000, rows: 3, wide: true }

export const ASSISTANT_FIELDS: Record<string, Field[]> = {
  clothing: [
    ABOUT("e.g. Women's ethnic and western wear, sizes XS–3XL. New arrivals every Friday."),
    LOCATION("e.g. New Road, Kathmandu (online orders nationwide)"),
    HOURS,
    { key: "delivery", kind: "text", label: "Delivery areas & charges", placeholder: "e.g. Inside valley Rs. 100, outside valley Rs. 150", max: 500 },
    { key: "deliveryTime", kind: "select", label: "Delivery time", options: ["Same day", "1-2 days", "3-5 days", "1 week"] },
    { key: "sizeGuide", kind: "area", label: "Size guide & fit", placeholder: "e.g. S = chest 34\", M = 36\", L = 38\". Kurtis run slightly small; suggest one size up.", max: 1500, rows: 3, wide: true },
    { key: "returnPolicy", kind: "select", label: "Returns & exchanges", options: ["No returns", "Exchange only (3 days)", "Exchange only (7 days)", "7-day return", "14-day return"] },
    { key: "codEnabled", kind: "toggle", label: "Cash on delivery", hint: "Customers can pay when the order arrives" },
    PAYMENTS, EXTRA,
  ],
  digital: [
    ABOUT("e.g. Steam, PUBG UC and Netflix gift cards, delivered instantly in chat."),
    LOCATION("e.g. Online only"),
    HOURS,
    { key: "delivery", kind: "text", label: "How customers receive it", placeholder: "e.g. Code sent in this chat right after payment is confirmed", max: 500 },
    { key: "deliveryTime", kind: "select", label: "Delivery time", options: ["Instantly", "Within 1 hour", "Same day", "1-2 days"] },
    { key: "returnPolicy", kind: "select", label: "Refund policy", options: ["No refunds once delivered", "Replacement if a code doesn't work", "7-day refund", "Refund before delivery only"] },
    PAYMENTS, EXTRA,
  ],
  consultancy: [
    ABOUT("e.g. Education consultancy for study abroad: Australia, UK and Canada. 10 years' experience."),
    LOCATION("e.g. Putalisadak, Kathmandu, or online on Zoom"),
    HOURS,
    { key: "bookingProcess", kind: "area", label: "How booking works", placeholder: "e.g. Appointments Sun–Fri 10–5. We confirm by phone within 2 hours. Free cancellation 24h before.", max: 1000, rows: 3, wide: true },
    PAYMENTS, EXTRA,
  ],
  hospitality: [
    ABOUT("e.g. Lakeside boutique hotel with 18 rooms, 5 minutes from Phewa Lake."),
    LOCATION("e.g. Lakeside-6, Pokhara. Free airport pickup."),
    { key: "checkInOut", kind: "text", label: "Check-in & check-out", placeholder: "e.g. Check-in 2 PM, check-out 12 PM", max: 200 },
    { key: "amenities", kind: "area", label: "Facilities", placeholder: "e.g. Free Wi-Fi, parking, rooftop restaurant, hot water 24/7, laundry", max: 1500, rows: 3 },
    { key: "bookingProcess", kind: "area", label: "Booking, advance & cancellation", placeholder: "e.g. 30% advance to confirm. Free cancellation up to 3 days before arrival.", max: 1000, rows: 3 },
    PAYMENTS, EXTRA,
  ],
  other: [
    ABOUT("e.g. Handmade candles and home decor, made to order."),
    LOCATION("e.g. Lalitpur, delivery all over Nepal"),
    HOURS,
    { key: "delivery", kind: "text", label: "Delivery or service area & charges", placeholder: "e.g. All over Nepal, Rs. 150", max: 500 },
    { key: "deliveryTime", kind: "select", label: "Delivery time", options: ["Same day", "1-2 days", "3-5 days", "1 week", "Made to order"] },
    { key: "returnPolicy", kind: "select", label: "Returns & exchanges", options: ["No returns", "Exchange only (3 days)", "Exchange only (7 days)", "7-day return", "14-day return"] },
    { key: "codEnabled", kind: "toggle", label: "Cash on delivery", hint: "Customers can pay when the order arrives" },
    PAYMENTS, EXTRA,
  ],
}
ASSISTANT_FIELDS.physical = ASSISTANT_FIELDS.clothing

/** How complete the essentials are (about + the category's first specific field). */
export function assistantReady(category: string, p: StoreProfile) {
  const f = ASSISTANT_FIELDS[category] || ASSISTANT_FIELDS.other
  const key = f.find((x) => x.key !== "about" && x.key !== "location" && x.kind !== "hours")?.key
  return p.about.trim().length >= 10 && (!key || String((p as any)[key] ?? "").trim().length > 0)
}

export function AssistantFields({ category, profile, set, disabled }: { category: string; profile: StoreProfile; set: Setter; disabled?: boolean }) {
  const fields = ASSISTANT_FIELDS[category] || ASSISTANT_FIELDS.other
  const input = "w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[13px] text-slate-800 transition focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-50 disabled:opacity-60"
  const lbl = "mb-1.5 block text-[12px] font-semibold text-slate-700"

  return (
    <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-2">
      <p className="flex items-start gap-2.5 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3.5 py-2.5 text-[12px] leading-relaxed text-indigo-900 sm:col-span-2">
        <Package className="mt-0.5 h-4 w-4 shrink-0 text-[#6366F1]" />
        <span>No need to list products or prices here. Torcia AI reads names, prices, sizes and stock straight from your <b>Products</b> page, so it's always up to date.</span>
      </p>
      {fields.map((f) => {
        const wide = f.wide || f.kind === "payments" || f.kind === "toggle"
        const cls = cn("block", wide && "sm:col-span-2")
        if (f.kind === "hours") return (
          <div key="hours" className={cls}>
            <span className={lbl}>{f.label}</span>
            <div className="grid grid-cols-2 gap-2">
              <input value={profile.days} onChange={(e) => set("days", e.target.value)} maxLength={80} placeholder="Sun–Fri" className={input} />
              <input value={profile.hours} onChange={(e) => set("hours", e.target.value)} maxLength={80} placeholder="10 AM – 7 PM" className={input} />
            </div>
          </div>
        )
        if (f.kind === "payments") return (
          <div key="payments" className={cls}>
            <span className={lbl}>{f.label}</span>
            <div className="flex flex-wrap gap-2">
              {PAYMENT_OPTIONS.map((m) => {
                const on = profile.payments.includes(m)
                return (
                  <button type="button" key={m} onClick={() => set("payments", on ? profile.payments.filter((x) => x !== m) : [...profile.payments, m])}
                    className={cn("flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition", on ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100")}>
                    {on ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />} {m}
                  </button>
                )
              })}
            </div>
          </div>
        )
        if (f.kind === "toggle") return (
          <button key={f.key} type="button" onClick={() => set("codEnabled", !profile.codEnabled)}
            className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-left transition hover:bg-slate-100 sm:col-span-2">
            <span className="flex-1"><span className="block text-[13px] font-bold text-slate-900">{f.label}</span><span className="text-[12px] text-slate-500">{f.hint}</span></span>
            <span className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", profile.codEnabled ? "bg-emerald-500" : "bg-slate-300")}>
              <span className={cn("absolute left-1 top-1 h-4 w-4 rounded-full bg-white transition-transform", profile.codEnabled && "translate-x-5")} />
            </span>
          </button>
        )
        const value = String((profile as any)[f.key] ?? "")
        const onChange = (v: string) => set(f.key as any, v as any)
        return (
          <label key={String(f.key)} className={cls}>
            <span className={lbl}>{f.label}</span>
            {f.kind === "select" ? (
              <select value={value} onChange={(e) => onChange(e.target.value)} className={input}>
                <option value="">Choose…</option>
                {Array.from(new Set([...f.options, ...(value ? [value] : [])])).map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : f.kind === "area" ? (
              <textarea value={value} onChange={(e) => onChange(e.target.value)} maxLength={f.max} rows={f.rows || 3} placeholder={f.placeholder} className={cn(input, "resize-y leading-relaxed")} />
            ) : (
              <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={f.max} placeholder={f.placeholder} className={input} />
            )}
            {f.hint && <span className="mt-1 block text-[11px] text-slate-400">{f.hint}</span>}
          </label>
        )
      })}
    </fieldset>
  )
}
