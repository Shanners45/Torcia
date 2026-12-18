"use client"

import { cn, formatMoney } from "@/lib/utils"
import { useState, useEffect } from "react"
import { Ticket, Plus, Loader2, Package, CheckCircle2, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { PageHeaderSkeleton, TableSkeleton } from "@/components/dashboard/skeletons"
import { Pager, PAGE_SIZE, pageRange, safeSearch } from "@/components/dashboard/pager"
import { Badge, EmptyState, PageHeader, Panel, PanelHead, SearchInput, Segmented, StatCard, Toolbar, btn, table } from "@/components/dashboard/kit"

export default function GiftCodesPage() {
  const supabase = createClient()
  const { merchant } = useMerchant()
  const [products, setProducts] = useState<any[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [selectedProduct, setSelectedProduct] = useState<any>(null)
  const [showModal, setShowModal] = useState(false)
  const [codesInput, setCodesInput] = useState("")
  const [saving, setSaving] = useState(false)
  const [stats, setStats] = useState<Record<string, { available: number, total: number }>>({})

  const [search, setSearch] = useState("")
  const [q, setQ] = useState("")
  const [kind, setKind] = useState<"digital" | "all">("digital")
  useEffect(() => { const t = setTimeout(() => { setQ(search); setPage(1) }, 300); return () => clearTimeout(t) }, [search])
  useEffect(() => { setPage(1) }, [kind])

  useEffect(() => {
    if (merchant) {
      fetchProducts()
    }
  }, [merchant, page, q, kind]) // eslint-disable-line react-hooks/exhaustive-deps

  const fetchProducts = async () => {
    // Only digital products or all products for digital store
    let query = supabase.from("products").select("*", { count: "exact" }).eq("merchant_id", merchant?.id)
    if (kind === "digital") query = query.eq("is_digital", true)
    const term = safeSearch(q)
    if (term) query = query.or(`name.ilike.%${term}%,product_tag.ilike.%${term}%`)
    const { data: prodData, count: prodCount } = await query.order("created_at", { ascending: false }).range(...pageRange(page))

    if (prodData) {
      setProducts(prodData)
      setTotal(prodCount || 0)
      
      // Fetch stats
      const { data: codesData } = await supabase
        .from("gift_codes")
        .select("product_id, status")
        .eq("merchant_id", merchant?.id)
        .in("product_id", prodData.map((p) => p.id))
        
      const newStats: Record<string, { available: number, total: number }> = {}
      prodData.forEach(p => {
        newStats[p.id] = { available: 0, total: 0 }
      })
      
      if (codesData) {
        codesData.forEach(code => {
          if (newStats[code.product_id]) {
            newStats[code.product_id].total++
            if (code.status === 'available') {
              newStats[code.product_id].available++
            }
          }
        })
      }
      setStats(newStats)
    }
    setLoading(false)
  }

  const handleAddCodes = async () => {
    if (!selectedProduct || !codesInput.trim()) return
    setSaving(true)
    
    const codesArray = codesInput.split('\n').map(c => c.trim()).filter(c => c)
    
    try {
      const res = await fetch('/api/gift-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: selectedProduct.id,
          codes: codesArray
        })
      })
      
      if (res.ok) {
        setCodesInput("")
        setShowModal(false)
        await fetchProducts()
      } else {
        toast.error("Couldn't save the codes. Please try again.")
      }
    } catch (e) {
      console.error(e)
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="space-y-6"><PageHeaderSkeleton /><TableSkeleton rows={6} cols={4} /></div>
  }

  const readyTotal = Object.values(stats).reduce((n, x) => n + x.available, 0)
  const emptyCount = products.filter((p) => (stats[p.id]?.available || 0) === 0).length
  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-12">
      <PageHeader title="Gift codes" description="Codes for your digital products. Torcia AI sends one to the customer as soon as the payment is confirmed. Codes are stored encrypted." />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatCard icon={Package} label={kind === "digital" ? "Digital products" : "Products"} value={total.toLocaleString()} sub="Matching your filters" />
        <StatCard icon={CheckCircle2} tone="green" label="Codes ready to send" value={readyTotal.toLocaleString()} sub="On this page" />
        <StatCard icon={Ticket} tone={emptyCount ? "rose" : "slate"} label="Out of codes" value={emptyCount.toLocaleString()} sub="Products on this page with none left" />
      </div>

      <Toolbar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search product name or tag" />
        <Segmented value={kind} onChange={setKind} options={[{ value: "digital", label: "Digital products" }, { value: "all", label: "All products" }]} />
      </Toolbar>

      <Panel>
        <PanelHead icon={ShieldCheck} title={`${total.toLocaleString()} product${total === 1 ? "" : "s"}`} right="Codes are encrypted at rest" />
        {products.length === 0 ? (
          <EmptyState icon={Package} title={q ? "No products match your search" : kind === "digital" ? "No digital products yet" : "No products yet"}
            body={kind === "digital" ? "Mark a product as digital in Products to sell codes, or switch to All products." : "Create a product first in Products."}
            action={kind === "digital" && !q ? <button onClick={() => setKind("all")} className={btn.secondary}>Show all products</button> : undefined} />
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead><tr className={table.headRow}>
                <th className={table.th}>Product</th><th className={table.th}>Price</th><th className={table.th}>Codes</th><th className={cn(table.th, "text-right")}><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody className={table.body}>
                {products.map((p) => {
                  const st = stats[p.id] || { available: 0, total: 0 }
                  return (
                    <tr key={p.id} className={table.row}>
                      <td className={table.td}>
                        <p className="font-semibold text-slate-900">{p.name}</p>
                        <p className="font-mono text-[11px] text-slate-400">#{p.product_tag}{p.is_digital ? "" : " · not marked digital"}</p>
                      </td>
                      <td className={cn(table.td, "font-semibold text-slate-900")}>{formatMoney(p.price)}</td>
                      <td className={table.td}>
                        <div className="flex items-center gap-2">
                          <Badge dot tone={st.available > 0 ? "green" : "rose"}>{st.available} ready</Badge>
                          <span className="text-[12px] text-slate-400">of {st.total} added</span>
                        </div>
                      </td>
                      <td className={cn(table.td, "text-right")}>
                        <button onClick={() => { setSelectedProduct(p); setShowModal(true) }} className={btn.secondary}><Plus className="h-4 w-4" /> Add codes</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} total={total} pageSize={PAGE_SIZE} onPage={setPage} />
      </Panel>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 backdrop-blur-[2px]" onClick={() => setShowModal(false)}>
          <div className="w-[500px] flex flex-col bg-white rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.08)] border border-slate-100" onClick={(e) => e.stopPropagation()}>
            <div className="p-6 border-b border-slate-100 flex justify-between items-center">
              <div>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Ticket className="w-5 h-5 text-indigo-500" />
                  Add Gift Codes
                </h3>
                <p className="text-[13px] text-slate-500 mt-1">For: <span className="font-bold text-slate-700">{selectedProduct?.name}</span></p>
              </div>
              <button onClick={() => setShowModal(false)} className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-xl transition-colors">
                <span className="font-bold text-lg leading-none">×</span>
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-3 bg-amber-50 border border-amber-100 rounded-xl flex gap-3 text-[13px] text-amber-800">
                <ShieldCheck className="w-5 h-5 shrink-0 text-amber-600" />
                <p>Codes are AES-256-GCM encrypted in the database immediately upon saving. They will only be decrypted and dispatched automatically after a successful payment.</p>
              </div>
              
              <div>
                <label className="block text-[12px] font-semibold text-gray-700 mb-1.5">Paste Codes (One per line)</label>
                <textarea
                  value={codesInput}
                  onChange={(e) => setCodesInput(e.target.value)}
                  placeholder="XXXX-YYYY-ZZZZ&#10;AAAA-BBBB-CCCC&#10;1234-5678-9012"
                  rows={6}
                  className="w-full px-4 py-2.5 font-mono text-[13px] bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 resize-none"
                />
                <p className="text-[12px] text-slate-500 font-medium mt-2 text-right">
                  {codesInput.split('\n').map(c => c.trim()).filter(c => c).length} valid codes found
                </p>
              </div>

              <button
                onClick={handleAddCodes}
                disabled={saving || codesInput.trim() === ""}
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[14px] disabled:opacity-50 transition-all flex justify-center shadow-lg shadow-indigo-500/25"
              >
                {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : "Encrypt & Save Codes"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
