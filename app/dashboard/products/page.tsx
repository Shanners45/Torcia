"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Package, Plus, Trash2, Edit3, ImageIcon, Copy, AlertTriangle, Layers, Download, Tags } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { PageHeaderSkeleton, Bone } from "@/components/dashboard/skeletons"
import { Pager, pageRange, safeSearch } from "@/components/dashboard/pager"
import { Badge, EmptyState, FilterSelect, PageHeader, Panel, PanelHead, SearchInput, Segmented, Toolbar, btn, downloadCsv, table } from "@/components/dashboard/kit"
import { cn, formatMoney } from "@/lib/utils"
import { effectivePrice, readDetails } from "@/lib/products"

export default function ProductsPage() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const { merchant, tier, role } = useMerchant()
  const [rows, setRows] = useState<any[] | null>(null)
  const [total, setTotal] = useState(0)
  const [allCount, setAllCount] = useState<number | null>(null)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState("")
  const [q, setQ] = useState("")
  const [category, setCategory] = useState("all")
  const [stock, setStock] = useState<"all" | "in" | "out">("all")
  const [categories, setCategories] = useState<string[]>([])
  const [confirmDelete, setConfirmDelete] = useState<any>(null)
  const canEdit = role === "admin" || role === "sub_admin"

  useEffect(() => { const t = setTimeout(() => { setQ(search); setPage(1) }, 300); return () => clearTimeout(t) }, [search])
  useEffect(() => { setPage(1) }, [category, stock])

  const load = useCallback(async () => {
    if (!merchant) return
    setRows(null)
    let query = supabase.from("products").select("*", { count: "exact" }).eq("merchant_id", merchant.id)
    const s = safeSearch(q)
    if (s) query = query.or(`name.ilike.%${s}%,category.ilike.%${s}%,product_tag.ilike.%${s}%`)
    if (category !== "all") query = query.eq("category", category)
    if (stock !== "all") query = query.eq("in_stock", stock === "in")
    const { data, count, error } = await query.order("created_at", { ascending: false }).range(...pageRange(page))
    if (error) toast.error("Couldn't load products.")
    setRows(data || [])
    setTotal(count || 0)
  }, [merchant, supabase, q, category, stock, page])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (!merchant) return
    supabase.from("products").select("category", { count: "exact" }).eq("merchant_id", merchant.id).limit(1000).then(({ data, count }) => {
      setAllCount(count || 0)
      setCategories(Array.from(new Set((data || []).map((r: any) => r.category).filter(Boolean))).sort() as string[])
    })
  }, [merchant, supabase, rows === null]) // eslint-disable-line react-hooks/exhaustive-deps

  const limit = tier?.max_products ?? -1
  const atLimit = limit !== -1 && allCount !== null && allCount >= limit

  const remove = async (p: any) => {
    setConfirmDelete(null)
    const { error } = await supabase.from("products").delete().eq("id", p.id)
    if (error) return toast.error(error.message.includes("foreign key") ? "This product has orders or gift codes linked to it. Mark it unavailable instead." : "Couldn't delete the product.")
    toast.success(`"${p.name}" deleted.`)
    load()
  }

  const toggleStock = async (p: any) => {
    const next = !p.in_stock
    setRows((list) => list?.map((x) => (x.id === p.id ? { ...x, in_stock: next } : x)) || list)
    const { error } = await supabase.from("products").update({ in_stock: next, updated_at: new Date().toISOString() }).eq("id", p.id)
    if (error) { setRows((list) => list?.map((x) => (x.id === p.id ? { ...x, in_stock: !next } : x)) || list); toast.error("Couldn't update availability.") }
  }

  if (!merchant) return <div className="mx-auto max-w-6xl space-y-6"><PageHeaderSkeleton /><Bone className="h-96 w-full rounded-[24px]" /></div>

  const filtered = !!q || category !== "all" || stock !== "all"
  const exportCsv = async () => {
    let query = supabase.from("products").select("*").eq("merchant_id", merchant.id)
    const s = safeSearch(q)
    if (s) query = query.or(`name.ilike.%${s}%,category.ilike.%${s}%,product_tag.ilike.%${s}%`)
    if (category !== "all") query = query.eq("category", category)
    if (stock !== "all") query = query.eq("in_stock", stock === "in")
    const { data, error } = await query.order("created_at", { ascending: false }).limit(5000)
    if (error) return toast.error("Couldn't export products.")
    downloadCsv(`products-${new Date().toISOString().slice(0, 10)}.csv`, ["Name", "Tag", "Category", "Price", "Price now", "Available", "Stock", "Digital", "Added"],
      (data || []).map((p: any) => [p.name, p.product_tag || p.item_code, p.category, p.price, effectivePrice(p), p.in_stock ? "yes" : "no", p.stock_quantity, p.is_digital ? "yes" : "no", p.created_at]))
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-12">
      <PageHeader title="Products"
        description={<>{allCount ?? "…"} product{allCount === 1 ? "" : "s"}{limit !== -1 ? ` of ${limit} on your ${tier?.display_name} plan` : ""} · Torcia AI sells from this catalog.</>}
        actions={<>
          <button onClick={exportCsv} disabled={!allCount} className={btn.secondary}><Download className="h-4 w-4" /> Export</button>
          {canEdit && (atLimit ? <Link href="/dashboard/billing" className={btn.primary}>Upgrade to add more</Link>
            : <Link href="/dashboard/products/new" className={btn.primary}><Plus className="h-4 w-4" /> Add product</Link>)}
        </>} />

      {atLimit && canEdit && (
        <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800"><AlertTriangle className="h-4 w-4" /> You've used all {limit} product slots on your plan.</div>
      )}

      <Toolbar right={
        <Segmented value={stock} onChange={setStock} options={[
          { value: "all", label: "All" }, { value: "in", label: "Available", dot: "bg-emerald-500" }, { value: "out", label: "Unavailable", dot: "bg-rose-500" },
        ]} />
      }>
        <SearchInput value={search} onChange={setSearch} placeholder="Search name, tag or category" />
        <FilterSelect label="Category" value={category} onChange={setCategory} icon={Tags}
          options={[{ value: "all", label: "All categories" }, ...categories.map((c) => ({ value: c, label: c }))]} />
        {filtered && <button onClick={() => { setSearch(""); setCategory("all"); setStock("all") }} className={btn.ghost}>Clear filters</button>}
      </Toolbar>

      <Panel>
        <PanelHead title={`${total.toLocaleString()} product${total === 1 ? "" : "s"}`} right={filtered ? "Filtered" : undefined} />
        {rows === null ? (
          <div className="space-y-3 p-5">{Array.from({ length: 6 }).map((_, i) => <Bone key={i} className="h-12 w-full" />)}</div>
        ) : rows.length === 0 ? (
          <EmptyState icon={Package} title={filtered ? "No products match these filters" : "No products yet"}
            body="Add products with photos, prices and options so Torcia AI can answer questions and take orders."
            action={canEdit && !filtered ? <Link href="/dashboard/products/new" className={btn.primary}><Plus className="h-4 w-4" /> Add product</Link> : undefined} />
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead><tr className={table.headRow}>
                <th className={table.th}>Product</th><th className={table.th}>Tag</th><th className={table.th}>Price</th><th className={table.th}>Availability</th>{canEdit && <th className={cn(table.th, "text-right")}><span className="sr-only">Actions</span></th>}
              </tr></thead>
              <tbody className={table.body}>
                {rows.map((p) => {
                  const d = readDetails(p)
                  const eff = effectivePrice(p)
                  return (
                    <tr key={p.id} className={cn(table.row, canEdit && "cursor-pointer")} onClick={() => canEdit && router.push(`/dashboard/products/${p.id}`)}>
                      <td className={table.td}>
                        <div className="flex items-center gap-3">
                          <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {d.images[0] ? <img src={d.images[0]} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageIcon className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 text-slate-300" />}
                            {d.images.length > 1 && <span className="absolute bottom-0.5 right-0.5 rounded bg-black/60 px-1 text-[9px] font-bold text-white">{d.images.length}</span>}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{p.name}</p>
                            <p className="flex items-center gap-1.5 text-[12px] text-slate-500">{p.category || "Uncategorised"}{p.is_digital ? " · Digital" : ""}{p.has_variants && <span className="inline-flex items-center gap-0.5"> · <Layers className="h-3 w-3" /> {p.variants?.length} options</span>}</p>
                          </div>
                        </div>
                      </td>
                      <td className={table.td} onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => { navigator.clipboard?.writeText(String(p.product_tag || p.item_code)); toast.success("Tag copied") }} title="Copy tag"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-semibold text-slate-600 hover:bg-slate-100">#{p.product_tag || p.item_code} <Copy className="h-3 w-3 opacity-50" /></button>
                      </td>
                      <td className={table.td}>
                        <span className="font-semibold text-slate-900">{p.has_variants ? "From " : ""}{formatMoney(eff)}</span>
                        {eff < Number(p.price) && <span className="ml-1.5 text-[12px] text-slate-400 line-through">{formatMoney(p.price)}</span>}
                      </td>
                      <td className={table.td} onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => canEdit && toggleStock(p)} disabled={!canEdit} title={canEdit ? "Click to switch" : undefined}>
                          <Badge dot tone={p.in_stock ? "green" : "rose"}>{p.in_stock ? "Available" : "Unavailable"}</Badge>
                        </button>
                        {p.stock_quantity != null && <span className="mt-1 block text-[11px] text-slate-400">{p.stock_quantity} in stock</span>}
                      </td>
                      {canEdit && (
                        <td className={cn(table.td, "text-right")} onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            <Link href={`/dashboard/products/${p.id}`} aria-label={`Edit ${p.name}`} title="Edit" className={btn.icon}><Edit3 className="h-4 w-4" /></Link>
                            <button onClick={() => setConfirmDelete(p)} aria-label={`Delete ${p.name}`} title="Delete" className={cn(btn.icon, "hover:border-rose-300 hover:text-rose-500")}><Trash2 className="h-4 w-4" /></button>
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} total={total} onPage={setPage} />
      </Panel>

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]" onClick={() => setConfirmDelete(null)}>
          <div className="page-enter w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[16px] font-bold text-slate-900">Delete "{confirmDelete.name}"?</h3>
            <p className="mt-2 text-[13px] text-slate-500">Torcia AI will stop offering it. Past orders keep their details. This can't be undone.</p>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setConfirmDelete(null)} className={cn(btn.secondary, "flex-1")}>Cancel</button>
              <button onClick={() => remove(confirmDelete)} className={cn(btn.primary, "flex-1 bg-rose-500 shadow-none hover:bg-rose-600")}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
