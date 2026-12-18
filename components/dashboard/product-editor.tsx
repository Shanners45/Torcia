"use client"

import { activeLocale, currencyLabel } from "@/lib/locale"
import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  ArrowLeft, ImagePlus, Loader2, Plus, Star, Trash2, X, CheckCircle2, Circle, Package, Truck, ShieldCheck, ListChecks, Tags, Layers, ChevronLeft, ChevronRight, Info,
} from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { cn, formatMoney } from "@/lib/utils"
import { combinations, comboKey, contentScore, readDetails, type ProductDetails, type VariantOption, type VariantRow } from "@/lib/products"

const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" }
const MAX_IMAGES = 8
const SPEC_SUGGESTIONS = ["Brand", "Material", "Model", "Colour", "Size", "Weight", "Origin", "Fit", "Capacity", "Power", "Ingredients", "Shelf life"]

type Form = {
  name: string; category: string; is_digital: boolean; in_stock: boolean
  price: string; stock: string; description: string
  details: ProductDetails
  variants: VariantRow[]; has_variants: boolean
}

const newTag = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return String(1_000_000 + (a[0] % 9_000_000)) }
const num = (v: string) => (v.trim() === "" ? null : Number(v))

function friendly(msg?: string) {
  if (!msg) return "Couldn't save. Please try again."
  if (msg.includes("PLAN_LIMIT_PRODUCTS")) return "You've reached your plan's product limit. Upgrade to add more."
  if (msg.includes("products_price_check")) return `Enter a price between ${formatMoney(0)} and ${formatMoney(10000000)}.`
  if (msg.includes("security") || msg.includes("permission")) return "Only store admins can change products."
  return "Couldn't save. Please try again."
}


/** 23:59:59 on a calendar day in the store's timezone, as an ISO timestamp. */
function endOfDayInZone(day: string, tz: string): string {
  const guess = new Date(`${day}T23:59:59Z`)
  const local = new Date(guess.toLocaleString("en-US", { timeZone: tz }))
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }))
  return new Date(guess.getTime() - (local.getTime() - utc.getTime())).toISOString()
}

export function ProductEditor({ productId }: { productId?: string }) {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const { merchant, role } = useMerchant()
  const [loaded, setLoaded] = useState(!productId)
  const [original, setOriginal] = useState<any>(null)
  const [categories, setCategories] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(0)
  const [detailsColumn, setDetailsColumn] = useState(true)
  const fileRef = useRef<HTMLInputElement>(null)
  const [f, setF] = useState<Form>({
    name: "", category: "", is_digital: false, in_stock: true, price: "", stock: "", description: "",
    details: { images: [], attributes: [{ name: "Brand", value: "" }], highlights: ["", "", ""], variant_options: [], warranty: { type: "none" }, shipping: { dangerous: false } },
    variants: [], has_variants: false,
  })

  useEffect(() => {
    if (!merchant) return
    supabase.from("products").select("category").eq("merchant_id", merchant.id).not("category", "is", null).limit(500)
      .then(({ data }) => setCategories(Array.from(new Set((data || []).map((r: any) => r.category).filter(Boolean))).slice(0, 30) as string[]))
    if (!productId) { if (merchant.store_category === "digital") setF((x) => ({ ...x, is_digital: true })); return }
    supabase.from("products").select("*").eq("id", productId).eq("merchant_id", merchant.id).maybeSingle().then(({ data, error }) => {
      if (error || !data) { toast.error("Product not found."); router.replace("/dashboard/products"); return }
      if (!("details" in data)) setDetailsColumn(false)
      const d = readDetails(data)
      setOriginal(data)
      setF({
        name: data.name || "", category: data.category || "", is_digital: !!data.is_digital, in_stock: data.in_stock !== false,
        price: String(data.price ?? ""), stock: data.stock_quantity == null ? "" : String(data.stock_quantity), description: data.description || "",
        details: {
          ...d,
          attributes: d.attributes.length ? d.attributes : [{ name: "Brand", value: d.brand || "" }],
          highlights: d.highlights.length ? d.highlights : ["", "", ""],
          warranty: d.warranty || { type: "none" }, shipping: d.shipping || { dangerous: false },
        },
        variants: Array.isArray(data.variants) ? data.variants.map((v: any) => ({ key: v.key || comboKey(v.options || {}), options: v.options || { Size: v.size, Colour: v.color }, price: Number(v.price ?? data.price), special_price: v.special_price ?? null, stock: v.stock ?? null, sku: v.sku || "", image: v.image || null, available: v.available !== false })) : [],
        has_variants: !!data.has_variants,
      })
      setLoaded(true)
    })
  }, [merchant, productId]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }))
  const setD = <K extends keyof ProductDetails>(k: K, v: ProductDetails[K]) => setF((x) => ({ ...x, details: { ...x.details, [k]: v } }))

  // Keep the variant table in sync with the option groups, preserving rows that still exist.
  const syncVariants = (options: VariantOption[]) => {
    const combos = combinations(options)
    setF((x) => {
      const byKey = new Map(x.variants.map((r) => [r.key, r]))
      const base = Number(x.price) || 0
      const rows = combos.map((o) => byKey.get(comboKey(o)) || { key: comboKey(o), options: o, price: base, special_price: null, stock: null, sku: "", image: null, available: true })
      return { ...x, details: { ...x.details, variant_options: options }, variants: rows }
    })
  }

  const uploadImages = async (files: FileList | File[]) => {
    if (!merchant) return
    const list = Array.from(files).slice(0, MAX_IMAGES - f.details.images.length)
    if (!list.length) return toast.error(`Up to ${MAX_IMAGES} photos per product.`)
    for (const file of list) {
      if (!IMAGE_TYPES[file.type]) { toast.error(`${file.name}: use PNG, JPG, WebP or GIF.`); continue }
      if (file.size > 5 * 1024 * 1024) { toast.error(`${file.name} is larger than 5 MB.`); continue }
      setUploading((n) => n + 1)
      const path = `${merchant.id}/${crypto.randomUUID()}.${IMAGE_TYPES[file.type]}`
      const { error } = await supabase.storage.from("product-images").upload(path, file, { contentType: file.type, cacheControl: "31536000" })
      setUploading((n) => n - 1)
      if (error) { toast.error(`Couldn't upload ${file.name}.`); continue }
      const url = supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl
      setF((x) => ({ ...x, details: { ...x.details, images: [...x.details.images, url].slice(0, MAX_IMAGES) } }))
    }
  }
  const moveImage = (i: number, dir: -1 | 1) => setF((x) => {
    const imgs = [...x.details.images]; const j = i + dir
    if (j < 0 || j >= imgs.length) return x
    ;[imgs[i], imgs[j]] = [imgs[j], imgs[i]]
    return { ...x, details: { ...x.details, images: imgs } }
  })

  const price = Number(f.price)
  const score = contentScore({
    name: f.name, category: f.category, images: f.details.images, description: f.description, highlights: f.details.highlights,
    attributes: f.details.attributes, price: f.has_variants ? Math.max(0, ...f.variants.map((v) => Number(v.price) || 0)) : price, isDigital: f.is_digital, weight: f.details.shipping?.weight_kg,
  })
  const canEdit = role === "admin" || role === "sub_admin"

  const validate = (): string | null => {
    if (f.name.trim().length < 2) return "Enter a product name."
    if (!f.details.images.length) return "Add at least one photo. Customers see it on WhatsApp."
    if (!f.has_variants && (!(price >= 0) || f.price.trim() === "" || price > 10_000_000)) return "Enter a valid price."
    if (f.has_variants) {
      if (!f.variants.length) return "Add option values (e.g. Colour: Red, Blue) or turn off options."
      if (f.variants.some((v) => !(Number(v.price) > 0))) return "Every option needs a price."
      if (f.variants.some((v) => v.special_price != null && Number(v.special_price) >= Number(v.price))) return "A special price must be lower than the regular price."
    }
    const sp = f.details.special_price
    if (!f.has_variants && sp != null && sp >= price) return "The special price must be lower than the regular price."
    if (f.details.video_url && !/^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(f.details.video_url)) return "Video must be a YouTube link."
    return null
  }

  const save = async () => {
    if (!merchant) return
    const err = validate()
    if (err) return toast.error(err)
    setSaving(true)
    const d = f.details
    const attributes = d.attributes.map((a) => ({ name: a.name.trim().slice(0, 40), value: a.value.trim().slice(0, 120) })).filter((a) => a.name && a.value).slice(0, 20)
    const details: ProductDetails = {
      images: d.images.slice(0, MAX_IMAGES),
      video_url: d.video_url?.trim() || undefined,
      brand: attributes.find((a) => a.name.toLowerCase() === "brand")?.value,
      attributes,
      highlights: d.highlights.map((h) => h.trim().slice(0, 140)).filter(Boolean).slice(0, 8),
      special_price: f.has_variants ? null : d.special_price ?? null,
      special_price_until: d.special_price_until || null,
      sku: d.sku?.trim().slice(0, 60) || undefined,
      variant_options: f.has_variants ? d.variant_options : [],
      shipping: f.is_digital ? undefined : d.shipping,
      warranty: d.warranty,
      delivery_note: d.delivery_note?.trim().slice(0, 200) || undefined,
    }
    const rows = f.has_variants ? f.variants.map((v) => ({ ...v, price: Math.round(Number(v.price) * 100) / 100, sku: v.sku?.trim().slice(0, 60) || "" })) : []
    const basePrice = f.has_variants ? Math.min(...rows.map((r) => r.price)) : Math.round(price * 100) / 100
    const stockTotal = f.has_variants ? (rows.every((r) => r.stock == null) ? null : rows.reduce((s, r) => s + (Number(r.stock) || 0), 0)) : num(f.stock)
    const fields: Record<string, unknown> = {
      name: f.name.trim().slice(0, 160), category: f.category.trim().slice(0, 80) || null, description: f.description.trim().slice(0, 5000) || null,
      price: basePrice, image_url: details.images[0] || null, in_stock: f.in_stock && (stockTotal == null || stockTotal > 0),
      is_digital: f.is_digital, has_variants: f.has_variants && rows.length > 0, variants: rows, stock_quantity: stockTotal,
      updated_at: new Date().toISOString(), details,
    }

    const run = async (payload: Record<string, unknown>) => {
      if (productId) return supabase.from("products").update(payload).eq("id", productId).select("id").maybeSingle()
      let res: any
      for (let i = 0; i < 3; i++) {
        const tag = newTag()
        res = await supabase.from("products").insert({ merchant_id: merchant.id, item_code: tag, product_tag: tag, ...payload }).select("id").maybeSingle()
        if (!res.error || !String(res.error.message).includes("duplicate")) break
      }
      return res
    }
    let { data, error } = await run(fields)
    if (error && /details/.test(error.message)) {
      // Database not updated yet: save everything that has a column, warn about the rest.
      const { details: _d, ...rest } = fields
      ;({ data, error } = await run(rest))
      if (!error) toast.warning("Saved, but photos beyond the first, specifications and shipping need the latest database update to be stored.")
    }
    setSaving(false)
    if (error || !data) return toast.error(friendly(error?.message))
    toast.success(productId ? "Product updated. Torcia AI uses the new details right away." : "Product published. Customers can now ask Torcia AI about it.")
    router.push("/dashboard/products")
  }

  if (!loaded || !merchant) {
    return <div className="mx-auto max-w-6xl space-y-4"><div className="shimmer h-8 w-48 rounded-lg" /><div className="grid gap-6 lg:grid-cols-[1fr_300px]"><div className="space-y-4">{[0, 1, 2].map((i) => <div key={i} className="shimmer h-64 rounded-[24px]" />)}</div><div className="shimmer h-72 rounded-[24px]" /></div></div>
  }

  const card = "rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)]"
  const input = "w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[13px] transition focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:opacity-60"
  const label = "mb-1.5 block text-[12px] font-semibold text-slate-700"
  const H = ({ id, icon: Icon, title, hint }: { id: string; icon: any; title: string; hint?: string }) => (
    <div id={id} className="mb-5 scroll-mt-24"><h2 className="flex items-center gap-2 text-[16px] font-bold text-slate-900"><Icon className="h-4 w-4 text-[#6366F1]" /> {title}</h2>{hint && <p className="mt-0.5 text-[12px] text-slate-500">{hint}</p>}</div>
  )

  return (
    <div className="mx-auto max-w-6xl pb-28">
      <Link href="/dashboard/products" className="mb-3 inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft className="h-3.5 w-3.5" /> Products</Link>
      <h1 className="mb-6 text-[26px] font-bold tracking-tight text-slate-900">{productId ? "Edit product" : "Add product"}</h1>
      {!detailsColumn && <p className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] text-amber-800">Your database hasn't been updated for detailed products yet. You can still edit; extra photos, specifications and shipping will be stored after the update.</p>}

      <fieldset disabled={!canEdit} className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0 space-y-6">
          {/* Basic information */}
          <section className={card}>
            <H id="basic" icon={Package} title="Basic information" />
            <div className="space-y-4">
              <label className="block"><span className={label}>Product name *</span>
                <div className="relative"><input value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={160} placeholder="e.g. Pure cotton round-neck T-shirt, black" className={cn(input, "pr-16")} />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">{f.name.length}/160</span></div></label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block"><span className={label}>Category</span>
                  <input value={f.category} onChange={(e) => set("category", e.target.value)} list="cats" maxLength={80} placeholder="e.g. Men's T-shirts" className={input} />
                  <datalist id="cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
                  {categories.length > 0 && <span className="mt-1.5 flex flex-wrap gap-1">{categories.slice(0, 5).map((c) => <button type="button" key={c} onClick={() => set("category", c)} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-200">{c}</button>)}</span>}
                </label>
                <div><span className={label}>Product type</span>
                  <div className="grid grid-cols-2 gap-2">
                    {[{ v: false, t: "Physical", s: "Shipped to the customer" }, { v: true, t: "Digital", s: "Code or download" }].map((o) => (
                      <button type="button" key={o.t} onClick={() => set("is_digital", o.v)} className={cn("rounded-xl border p-2.5 text-left", f.is_digital === o.v ? "border-indigo-300 bg-indigo-50 ring-2 ring-indigo-100" : "border-slate-200 hover:bg-slate-50")}>
                        <span className="block text-[13px] font-semibold text-slate-800">{o.t}</span><span className="block text-[11px] text-slate-500">{o.s}</span></button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <span className={label}>Photos * <span className="font-normal text-slate-400">({f.details.images.length}/{MAX_IMAGES} · first photo is the main one · 3+ recommended)</span></span>
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
                  {f.details.images.map((src, i) => (
                    <div key={src} className="group relative aspect-square overflow-hidden rounded-2xl border border-slate-200 bg-slate-50">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt="" className="h-full w-full object-cover" />
                      {i === 0 && <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded-md bg-[#6366F1] px-1.5 py-0.5 text-[10px] font-bold text-white"><Star className="h-2.5 w-2.5" /> Main</span>}
                      <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-black/60 to-transparent p-1.5 opacity-0 transition group-hover:opacity-100">
                        <span className="flex gap-1">
                          <button type="button" onClick={() => moveImage(i, -1)} aria-label="Move left" className="rounded bg-white/90 p-1"><ChevronLeft className="h-3 w-3" /></button>
                          <button type="button" onClick={() => moveImage(i, 1)} aria-label="Move right" className="rounded bg-white/90 p-1"><ChevronRight className="h-3 w-3" /></button>
                        </span>
                        <button type="button" onClick={() => setD("images", f.details.images.filter((x) => x !== src))} aria-label="Remove photo" className="rounded bg-white/90 p-1 text-rose-600"><X className="h-3 w-3" /></button>
                      </div>
                    </div>
                  ))}
                  {f.details.images.length < MAX_IMAGES && (
                    <button type="button" onClick={() => fileRef.current?.click()}
                      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); uploadImages(e.dataTransfer.files) }}
                      className="flex aspect-square flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-slate-300 text-slate-400 hover:border-indigo-300 hover:bg-indigo-50/40 hover:text-indigo-500">
                      {uploading ? <Loader2 className="h-6 w-6 animate-spin" /> : <ImagePlus className="h-6 w-6" />}
                      <span className="text-[11px] font-semibold">{uploading ? "Uploading…" : "Add photos"}</span>
                    </button>
                  )}
                </div>
                <input ref={fileRef} type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { if (e.target.files) uploadImages(e.target.files); e.target.value = "" }} />
                <p className="mt-2 text-[11px] text-slate-500">Square photos on a plain background work best. Max 5 MB each.</p>
              </div>
              <label className="block"><span className={label}>Video (optional)</span>
                <input value={f.details.video_url || ""} onChange={(e) => setD("video_url", e.target.value)} placeholder="https://youtube.com/watch?v=…" className={input} /></label>
            </div>
          </section>

          {/* Specifications */}
          <section className={card}>
            <H id="specs" icon={Tags} title="Specifications" hint="Details customers ask about. Torcia AI answers from these, so add whatever matters for your product." />
            <div className="space-y-2">
              {f.details.attributes.map((a, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_36px] gap-2">
                  <input value={a.name} onChange={(e) => setD("attributes", f.details.attributes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} list="spec-names" placeholder="e.g. Material" maxLength={40} className={input} />
                  <input value={a.value} onChange={(e) => setD("attributes", f.details.attributes.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} placeholder="e.g. 100% cotton" maxLength={120} className={input} />
                  <button type="button" onClick={() => setD("attributes", f.details.attributes.filter((_, j) => j !== i))} aria-label="Remove" className="rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-500"><Trash2 className="mx-auto h-4 w-4" /></button>
                </div>
              ))}
              <datalist id="spec-names">{SPEC_SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button type="button" onClick={() => setD("attributes", [...f.details.attributes, { name: "", value: "" }].slice(0, 20))} className="flex items-center gap-1 rounded-lg border border-dashed border-slate-300 px-2.5 py-1 text-[12px] font-semibold text-slate-600 hover:bg-slate-50"><Plus className="h-3 w-3" /> Add specification</button>
                {SPEC_SUGGESTIONS.filter((s) => !f.details.attributes.some((a) => a.name.toLowerCase() === s.toLowerCase())).slice(0, 6).map((s) => (
                  <button type="button" key={s} onClick={() => setD("attributes", [...f.details.attributes, { name: s, value: "" }].slice(0, 20))} className="rounded-lg bg-slate-100 px-2.5 py-1 text-[12px] text-slate-600 hover:bg-slate-200">+ {s}</button>
                ))}
              </div>
            </div>
          </section>

          {/* Price, stock & variants */}
          <section className={card}>
            <H id="price" icon={Layers} title="Price, stock & options" hint="Add options if the product comes in different sizes, colours or versions." />
            <button type="button" onClick={() => { const on = !f.has_variants; set("has_variants", on); if (on && !f.details.variant_options.length) syncVariants([{ name: "Colour", values: [] }]) }}
              className="mb-5 flex w-full items-center gap-3 rounded-2xl border border-slate-200 p-3.5 text-left hover:bg-slate-50">
              <span className={cn("relative h-6 w-11 shrink-0 rounded-full transition", f.has_variants ? "bg-indigo-500" : "bg-slate-300")}><span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all", f.has_variants ? "left-[22px]" : "left-0.5")} /></span>
              <span><span className="block text-[13px] font-semibold text-slate-800">This product has options</span><span className="text-[11px] text-slate-500">e.g. Colour: Black, White · Size: S, M, L. Each combination gets its own price and stock.</span></span>
            </button>

            {!f.has_variants ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block"><span className={label}>Price ({currencyLabel()}) *</span><input type="number" min={0} step="0.01" inputMode="decimal" value={f.price} onChange={(e) => set("price", e.target.value)} className={input} /></label>
                <label className="block"><span className={label}>Special price</span><input type="number" min={0} step="0.01" value={f.details.special_price ?? ""} onChange={(e) => setD("special_price", num(e.target.value))} placeholder="Optional" className={input} /></label>
                <label className="block"><span className={label}>Quantity in stock</span><input type="number" min={0} step={1} value={f.stock} onChange={(e) => set("stock", e.target.value)} placeholder="Not tracked" className={input} /></label>
                <label className="block"><span className={label}>SKU</span><input value={f.details.sku || ""} onChange={(e) => setD("sku", e.target.value)} maxLength={60} placeholder="Your code" className={input} /></label>
              </div>
            ) : (
              <div className="space-y-4">
                {f.details.variant_options.map((o, gi) => (
                  <OptionGroup key={gi} option={o} onChange={(next) => syncVariants(f.details.variant_options.map((x, j) => (j === gi ? next : x)))}
                    onRemove={() => syncVariants(f.details.variant_options.filter((_, j) => j !== gi))} inputCls={input} />
                ))}
                {f.details.variant_options.length < 3 && (
                  <button type="button" onClick={() => syncVariants([...f.details.variant_options, { name: f.details.variant_options.some((o) => o.name === "Size") ? "" : "Size", values: [] }])}
                    className="flex items-center gap-1 rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-50"><Plus className="h-3 w-3" /> Add another option</button>
                )}
                {f.variants.length > 0 && (
                  <div className="overflow-x-auto rounded-2xl border border-slate-200">
                    <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2 text-[12px]">
                      <span className="font-semibold text-slate-600">Apply to all:</span>
                      <BulkInput placeholder="Price" onApply={(v) => setF((x) => ({ ...x, variants: x.variants.map((r) => ({ ...r, price: v })) }))} />
                      <BulkInput placeholder="Stock" onApply={(v) => setF((x) => ({ ...x, variants: x.variants.map((r) => ({ ...r, stock: Math.floor(v) })) }))} />
                    </div>
                    <table className="w-full min-w-[720px] text-left text-[12px]">
                      <thead><tr className="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                        <th className="px-3 py-2">Option</th><th className="px-3 py-2">Price *</th><th className="px-3 py-2">Special</th><th className="px-3 py-2">Stock</th><th className="px-3 py-2">SKU</th><th className="px-3 py-2">Photo</th><th className="px-3 py-2">On sale</th>
                      </tr></thead>
                      <tbody className="divide-y divide-slate-50">
                        {f.variants.map((r, i) => {
                          const upd = (patch: Partial<VariantRow>) => setF((x) => ({ ...x, variants: x.variants.map((v, j) => (j === i ? { ...v, ...patch } : v)) }))
                          return (
                            <tr key={r.key}>
                              <td className="px-3 py-2 font-semibold text-slate-700">{r.key}</td>
                              <td className="px-3 py-2"><input type="number" min={0} value={r.price || ""} onChange={(e) => upd({ price: Number(e.target.value) })} className="w-24 rounded-lg border border-slate-200 px-2 py-1.5" /></td>
                              <td className="px-3 py-2"><input type="number" min={0} value={r.special_price ?? ""} onChange={(e) => upd({ special_price: num(e.target.value) })} className="w-24 rounded-lg border border-slate-200 px-2 py-1.5" /></td>
                              <td className="px-3 py-2"><input type="number" min={0} value={r.stock ?? ""} onChange={(e) => upd({ stock: e.target.value === "" ? null : Math.max(0, Math.floor(Number(e.target.value))) })} placeholder="—" className="w-20 rounded-lg border border-slate-200 px-2 py-1.5" /></td>
                              <td className="px-3 py-2"><input value={r.sku || ""} onChange={(e) => upd({ sku: e.target.value })} maxLength={60} className="w-28 rounded-lg border border-slate-200 px-2 py-1.5" /></td>
                              <td className="px-3 py-2">
                                <select value={r.image || ""} onChange={(e) => upd({ image: e.target.value || null })} className="w-24 rounded-lg border border-slate-200 px-1.5 py-1.5" aria-label={`Photo for ${r.key}`}>
                                  <option value="">Main</option>{f.details.images.map((src, k) => <option key={src} value={src}>Photo {k + 1}</option>)}
                                </select>
                              </td>
                              <td className="px-3 py-2"><input type="checkbox" checked={r.available !== false} onChange={(e) => upd({ available: e.target.checked })} aria-label={`${r.key} available`} /></td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="block"><span className={label}>Special price ends</span>
                <input type="date" value={f.details.special_price_until ? String(f.details.special_price_until).slice(0, 10) : ""} onChange={(e) => setD("special_price_until", e.target.value ? endOfDayInZone(e.target.value, activeLocale().timezone) : null)} className={input} />
                <span className="mt-1 block text-[11px] text-slate-500">Leave empty to keep special prices running.</span></label>
              <button type="button" onClick={() => set("in_stock", !f.in_stock)} className="flex items-center gap-3 rounded-2xl border border-slate-200 p-3 text-left hover:bg-slate-50">
                <span className={cn("relative h-6 w-11 shrink-0 rounded-full transition", f.in_stock ? "bg-emerald-500" : "bg-slate-300")}><span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all", f.in_stock ? "left-[22px]" : "left-0.5")} /></span>
                <span><span className="block text-[13px] font-semibold text-slate-800">Available to order</span><span className="text-[11px] text-slate-500">Off hides it from Torcia AI. Stock 0 also marks it sold out.</span></span>
              </button>
            </div>
          </section>

          {/* Description */}
          <section className={card}>
            <H id="description" icon={ListChecks} title="Description" />
            <label className="block"><span className={label}>Main description</span>
              <textarea value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={5000} rows={7} placeholder="What it is, who it's for, what's in the box, how to use or care for it…" className={cn(input, "resize-y leading-relaxed")} />
              <span className="mt-1 block text-right text-[11px] text-slate-400">{f.description.length}/5000</span></label>
            <span className={label}>Highlights <span className="font-normal text-slate-400">(short selling points, shown and spoken by the AI)</span></span>
            <div className="space-y-2">
              {f.details.highlights.map((h, i) => (
                <div key={i} className="flex gap-2">
                  <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#6366F1]" />
                  <input value={h} onChange={(e) => setD("highlights", f.details.highlights.map((x, j) => (j === i ? e.target.value : x)))} maxLength={140} placeholder={["e.g. Breathable 180 GSM cotton", "e.g. Doesn't shrink after washing", "e.g. Free delivery inside the valley"][i] || "Another highlight"} className={input} />
                  <button type="button" onClick={() => setD("highlights", f.details.highlights.filter((_, j) => j !== i))} aria-label="Remove highlight" className="rounded-xl px-2 text-slate-400 hover:bg-rose-50 hover:text-rose-500"><X className="h-4 w-4" /></button>
                </div>
              ))}
              {f.details.highlights.length < 8 && <button type="button" onClick={() => setD("highlights", [...f.details.highlights, ""])} className="flex items-center gap-1 rounded-lg border border-dashed border-slate-300 px-2.5 py-1 text-[12px] font-semibold text-slate-600 hover:bg-slate-50"><Plus className="h-3 w-3" /> Add highlight</button>}
            </div>
          </section>

          {/* Shipping & warranty */}
          <section className={card}>
            <H id="shipping" icon={Truck} title={f.is_digital ? "Delivery & warranty" : "Shipping & warranty"} />
            {!f.is_digital && (
              <div className="mb-5 grid gap-4 sm:grid-cols-4">
                <label className="block"><span className={label}>Package weight (kg)</span><input type="number" min={0} step="0.001" value={f.details.shipping?.weight_kg ?? ""} onChange={(e) => setD("shipping", { ...f.details.shipping, weight_kg: num(e.target.value) })} className={input} /></label>
                {(["length_cm", "width_cm", "height_cm"] as const).map((k) => (
                  <label key={k} className="block"><span className={label}>{k.split("_")[0][0].toUpperCase() + k.split("_")[0].slice(1)} (cm)</span>
                    <input type="number" min={0} step="0.1" value={(f.details.shipping as any)?.[k] ?? ""} onChange={(e) => setD("shipping", { ...f.details.shipping, [k]: num(e.target.value) })} className={input} /></label>
                ))}
                <div className="sm:col-span-4"><span className={label}>Dangerous goods</span>
                  <div className="flex gap-4 text-[13px] text-slate-700">
                    <label className="flex items-center gap-2"><input type="radio" checked={!f.details.shipping?.dangerous} onChange={() => setD("shipping", { ...f.details.shipping, dangerous: false })} /> None</label>
                    <label className="flex items-center gap-2"><input type="radio" checked={!!f.details.shipping?.dangerous} onChange={() => setD("shipping", { ...f.details.shipping, dangerous: true })} /> Contains battery, flammables or liquid</label>
                  </div>
                </div>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block"><span className={label}>Warranty</span>
                <select value={f.details.warranty?.type || "none"} onChange={(e) => setD("warranty", { ...f.details.warranty, type: e.target.value as any })} className={input}>
                  <option value="none">No warranty</option><option value="seller">Seller warranty</option><option value="brand">Brand warranty</option>
                </select></label>
              <label className="block"><span className={label}>Warranty period</span>
                <input disabled={(f.details.warranty?.type || "none") === "none"} value={f.details.warranty?.period || ""} onChange={(e) => setD("warranty", { type: f.details.warranty?.type || "seller", period: e.target.value.slice(0, 40) })} placeholder="e.g. 6 months" className={input} /></label>
              <label className="block"><span className={label}>{f.is_digital ? "Delivery note" : "Delivery note"}</span>
                <input value={f.details.delivery_note || ""} onChange={(e) => setD("delivery_note", e.target.value)} maxLength={200} placeholder={f.is_digital ? "e.g. Code sent instantly after payment" : "e.g. Ships in 24 hours"} className={input} /></label>
            </div>
          </section>
        </div>

        {/* Right rail */}
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div className={cn(card, "p-5")}>
            <div className="mb-1 flex items-center justify-between"><span className="text-[13px] font-bold text-slate-900">Listing quality</span><span className="text-[20px] font-black text-slate-900">{score.score}%</span></div>
            <p className={cn("mb-3 text-[12px] font-bold", score.score >= 85 ? "text-emerald-600" : score.score >= 60 ? "text-indigo-600" : score.score >= 35 ? "text-amber-600" : "text-rose-600")}>{score.label}</p>
            <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-100"><div className={cn("h-full rounded-full transition-all", score.score >= 85 ? "bg-emerald-500" : score.score >= 60 ? "bg-indigo-500" : "bg-amber-400")} style={{ width: `${score.score}%` }} /></div>
            <ul className="space-y-2">
              {score.checks.map((c) => (
                <li key={c.key}><a href={`#${c.section}`} className="flex items-start gap-2 text-[12px] text-slate-600 hover:text-slate-900">
                  {c.ok ? <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-500" /> : <Circle className="mt-px h-3.5 w-3.5 shrink-0 text-slate-300" />}<span className={c.ok ? "text-slate-400 line-through" : ""}>{c.label}</span></a></li>
              ))}
            </ul>
          </div>
          <div className={cn(card, "p-5 text-[12px] text-slate-600")}>
            <p className="mb-2 flex items-center gap-1.5 font-bold text-slate-900"><Info className="h-3.5 w-3.5 text-[#6366F1]" /> How Torcia uses this</p>
            <p>Torcia AI answers price, stock, option and warranty questions from this page, sends the main photo on WhatsApp, and only offers options that are in stock.</p>
            {original?.product_tag && <p className="mt-2">Product tag: <b className="font-mono">#{original.product_tag}</b></p>}
          </div>
          {f.has_variants && f.variants.length > 0 && (
            <div className={cn(card, "p-5 text-[12px]")}><p className="mb-1 font-bold text-slate-900">{f.variants.length} option{f.variants.length > 1 ? "s" : ""}</p>
              <p className="text-slate-500">From {formatMoney(Math.min(...f.variants.map((v) => Number(v.special_price || v.price) || 0)))}</p></div>
          )}
        </aside>
      </fieldset>

      {canEdit && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-6 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-end gap-3">
            <span className="mr-auto hidden items-center gap-1.5 text-[12px] text-slate-500 sm:flex"><ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> Changes go live for Torcia AI immediately</span>
            <Link href="/dashboard/products" className="rounded-xl px-4 py-2.5 text-[13px] font-semibold text-slate-600 hover:bg-slate-50">Cancel</Link>
            <button onClick={save} disabled={saving || uploading > 0} className="flex items-center gap-2 rounded-xl bg-[#6366F1] px-6 py-2.5 text-[13px] font-bold text-white shadow-md shadow-indigo-500/20 hover:bg-indigo-600 disabled:opacity-50">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} {productId ? "Save changes" : "Publish product"}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function OptionGroup({ option, onChange, onRemove, inputCls }: { option: VariantOption; onChange: (o: VariantOption) => void; onRemove: () => void; inputCls: string }) {
  const [value, setValue] = useState("")
  const add = () => {
    const parts = value.split(",").map((v) => v.trim().slice(0, 30)).filter(Boolean)
    const next = Array.from(new Set([...option.values, ...parts])).slice(0, 20)
    if (next.length !== option.values.length) onChange({ ...option, values: next })
    setValue("")
  }
  return (
    <div className="rounded-2xl border border-slate-200 p-4">
      <div className="mb-3 flex items-center gap-2">
        <input value={option.name} onChange={(e) => onChange({ ...option, name: e.target.value.slice(0, 30) })} list="option-names" placeholder="Option name (e.g. Colour)" className={cn(inputCls, "max-w-[220px] font-semibold")} />
        <datalist id="option-names">{["Colour", "Size", "Storage", "Flavour", "Pack size", "Material"].map((s) => <option key={s} value={s} />)}</datalist>
        <button type="button" onClick={onRemove} className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-500" aria-label="Remove option"><Trash2 className="h-4 w-4" /></button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {option.values.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-[12px] font-semibold text-indigo-700">{v}
            <button type="button" onClick={() => onChange({ ...option, values: option.values.filter((x) => x !== v) })} aria-label={`Remove ${v}`}><X className="h-3 w-3" /></button></span>
        ))}
        <input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add() } }} onBlur={add}
          placeholder="Type a value, press Enter" className="min-w-[160px] flex-1 rounded-full border border-dashed border-slate-300 px-3 py-1 text-[12px] focus:outline-none" />
      </div>
    </div>
  )
}

function BulkInput({ placeholder, onApply }: { placeholder: string; onApply: (v: number) => void }) {
  const [v, setV] = useState("")
  return (
    <span className="flex items-center gap-1">
      <input type="number" min={0} value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1" />
      <button type="button" onClick={() => { if (v !== "") { onApply(Number(v)); setV("") } }} className="rounded-lg bg-white px-2 py-1 font-semibold text-indigo-600 ring-1 ring-slate-200 hover:bg-indigo-50">Apply</button>
    </span>
  )
}
