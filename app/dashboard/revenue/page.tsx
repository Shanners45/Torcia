"use client"

import { useEffect, useMemo, useState } from "react"
import { merchantTypes, sellsProducts, sellsServices } from "@/lib/business"
import { TrendingUp, TrendingDown, ShoppingBag, Receipt, Users, Clock, Download, Banknote, Percent } from "lucide-react"
import { useMerchant } from "@/lib/merchant-context"
import { PageHeaderSkeleton, StatCardsSkeleton, Bone } from "@/components/dashboard/skeletons"
import { cn, formatMoney } from "@/lib/utils"

const RANGES = [{ k: "7d", l: "7 days" }, { k: "30d", l: "30 days" }, { k: "90d", l: "90 days" }, { k: "365d", l: "12 months" }]
const LABEL: Record<string, string> = { whatsapp: "WhatsApp", instagram: "Instagram", messenger: "Messenger", tiktok: "TikTok", nepalpay: "NepalPay", fonepay: "Fonepay", cod: "Cash on delivery", other: "Other" }

export default function RevenuePage() {
  const { merchant } = useMerchant()
  const [range, setRange] = useState("30d")
  const [d, setD] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    if (!merchant) return
    setD(null); setErr(null)
    fetch(`/api/revenue?range=${range}`, { cache: "no-store" }).then(async (r) => {
      const data = await r.json().catch(() => ({}))
      if (!r.ok) setErr(data.error || "Couldn't load revenue.")
      else setD(data)
    }).catch(() => setErr("Network error."))
  }, [merchant, range])

  // Weekly buckets for long ranges keep the chart readable.
  const bars = useMemo(() => {
    if (!d) return []
    const s = d.series as { date: string; sales: number; orders: number }[]
    if (s.length <= 31) return s.map((x) => ({ label: x.date.slice(5), sales: x.sales, orders: x.orders }))
    const size = s.length > 120 ? 30 : 7
    const out: { label: string; sales: number; orders: number }[] = []
    for (let i = 0; i < s.length; i += size) {
      const chunk = s.slice(i, i + size)
      out.push({ label: chunk[0].date.slice(5), sales: chunk.reduce((a, b) => a + b.sales, 0), orders: chunk.reduce((a, b) => a + b.orders, 0) })
    }
    return out
  }, [d])

  const exportCsv = () => {
    if (!d) return
    const rows = [["date", "sales_npr", "orders"], ...d.series.map((x: any) => [x.date, x.sales, x.orders])]
    const blob = new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" })
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob)
    a.download = `torcia-revenue-${range}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const isServices = sellsServices(merchantTypes(merchant)) && !sellsProducts(merchantTypes(merchant))

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-slate-900">Revenue</h1>
          <p className="mt-1 text-[14px] text-slate-500">{isServices ? "Paid invoices and payments" : "Paid orders"} only. Unpaid QRs and cancelled orders aren't counted.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-xl border border-slate-200 bg-white p-1">
            {RANGES.map((r) => (
              <button key={r.k} onClick={() => setRange(r.k)} className={cn("rounded-lg px-3 py-1.5 text-[12px] font-semibold transition", range === r.k ? "bg-[#6366F1] text-white" : "text-slate-500 hover:text-slate-800")}>{r.l}</button>
            ))}
          </div>
          <button onClick={exportCsv} disabled={!d} className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"><Download className="h-3.5 w-3.5" /> CSV</button>
        </div>
      </div>

      {err && <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-[13px] text-rose-700">{err}</div>}

      {!d && !err ? (
        <div className="space-y-6"><StatCardsSkeleton count={4} /><Bone className="h-80 w-full rounded-[24px]" /><div className="grid gap-4 lg:grid-cols-3"><Bone className="h-60 rounded-[24px] lg:col-span-2" /><Bone className="h-60 rounded-[24px]" /></div></div>
      ) : d && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Kpi icon={Banknote} label="Revenue" value={formatMoney(d.totals.gross)} change={d.totals.grossChange} />
            <Kpi icon={ShoppingBag} label={isServices ? "Paid orders" : "Orders"} value={d.totals.orders.toLocaleString()} change={d.totals.ordersChange} />
            <Kpi icon={Receipt} label="Average order" value={formatMoney(d.totals.aov)} sub={`${d.totals.invoicesPaid} paid invoice${d.totals.invoicesPaid === 1 ? "" : "s"}`} />
            <Kpi icon={Percent} label="Paid conversion" value={`${d.totals.conversion}%`} sub="Orders created → paid" />
          </div>

          <section className="rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-slate-900">Sales over time</h2>
              <span className="text-[12px] text-slate-500">{hover !== null && bars[hover] ? `${bars[hover].label}: ${formatMoney(bars[hover].sales)} · ${bars[hover].orders} orders` : "Hover a bar for details"}</span>
            </div>
            {d.totals.gross === 0 ? (
              <div className="flex h-56 flex-col items-center justify-center text-center"><TrendingUp className="mb-2 h-8 w-8 text-slate-200" /><p className="text-[13px] text-slate-500">No paid sales in this period yet.</p></div>
            ) : (
              <div className="flex h-56 items-end gap-[3px]" onMouseLeave={() => setHover(null)}>
                {bars.map((b, i) => {
                  const max = Math.max(1, ...bars.map((x) => x.sales))
                  return (
                    <div key={i} className="flex h-full flex-1 flex-col justify-end" onMouseEnter={() => setHover(i)}>
                      <div className={cn("w-full rounded-t-md transition-colors", hover === i ? "bg-indigo-600" : "bg-indigo-400/80")} style={{ height: `${Math.max(b.sales > 0 ? 3 : 1, (b.sales / max) * 100)}%` }} />
                    </div>
                  )
                })}
              </div>
            )}
            <div className="mt-2 flex justify-between text-[10px] text-slate-400"><span>{bars[0]?.label}</span><span>{bars[Math.floor(bars.length / 2)]?.label}</span><span>{bars[bars.length - 1]?.label}</span></div>
          </section>

          <div className="grid gap-4 lg:grid-cols-3">
            <section className="rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)] lg:col-span-2">
              <h2 className="mb-4 text-[15px] font-bold text-slate-900">Top {isServices ? "items" : "products"}</h2>
              {d.topProducts.length === 0 ? <p className="text-[13px] text-slate-500">No sales yet.</p> : (
                <ul className="space-y-3">
                  {d.topProducts.map((p: any) => {
                    const max = d.topProducts[0].revenue || 1
                    return (
                      <li key={p.name}>
                        <div className="mb-1 flex justify-between gap-3 text-[13px]"><span className="truncate font-semibold text-slate-800">{p.name}</span><span className="shrink-0 text-slate-600">{formatMoney(p.revenue)} · {p.qty} sold</span></div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${(p.revenue / max) * 100}%` }} /></div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
            <section className="space-y-5 rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
              <Breakdown title="By channel" rows={d.byChannel} />
              <Breakdown title="By payment" rows={d.byPayment} />
            </section>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Mini icon={Clock} label="Awaiting payment" value={formatMoney(d.totals.pending)} />
            <Mini icon={TrendingDown} label="Refunded" value={formatMoney(d.totals.refunded)} />
            <Mini icon={ShoppingBag} label="Cancelled / expired" value={String(d.totals.cancelled)} />
            <Mini icon={Users} label="Repeat customers" value={`${d.totals.repeatRate}%`} sub={`${d.totals.customers} paying customers`} />
          </div>
        </>
      )}
      {!merchant && <PageHeaderSkeleton />}
    </div>
  )
}

function Kpi({ icon: Icon, label, value, change, sub }: { icon: any; label: string; value: string; change?: number; sub?: string }) {
  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-[0_8px_30px_rgb(0,0,0,0.03)]">
      <div className="mb-3 flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600"><Icon className="h-4 w-4" /></span><span className="text-[12px] font-semibold text-slate-500">{label}</span></div>
      <p className="text-[22px] font-black text-slate-900">{value}</p>
      {change !== undefined ? (
        <p className={cn("mt-0.5 flex items-center gap-1 text-[12px] font-semibold", change >= 0 ? "text-emerald-600" : "text-rose-600")}>
          {change >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />} {change >= 0 ? "+" : ""}{change}% vs previous period
        </p>
      ) : sub && <p className="mt-0.5 text-[12px] text-slate-500">{sub}</p>}
    </div>
  )
}

function Mini({ icon: Icon, label, value, sub }: { icon: any; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-4">
      <p className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-500"><Icon className="h-3.5 w-3.5" /> {label}</p>
      <p className="mt-1 text-[17px] font-bold text-slate-900">{value}</p>
      {sub && <p className="text-[11px] text-slate-400">{sub}</p>}
    </div>
  )
}

function Breakdown({ title, rows }: { title: string; rows: { key: string; sales: number; orders: number }[] }) {
  const total = rows.reduce((s, r) => s + r.sales, 0) || 1
  return (
    <div>
      <h3 className="mb-2 text-[13px] font-bold text-slate-900">{title}</h3>
      {rows.length === 0 ? <p className="text-[12px] text-slate-500">—</p> : rows.map((r) => (
        <div key={r.key} className="mb-2">
          <div className="flex justify-between text-[12px]"><span className="text-slate-700">{LABEL[r.key] || r.key}</span><span className="font-semibold text-slate-800">{Math.round((r.sales / total) * 100)}%</span></div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-violet-500" style={{ width: `${(r.sales / total) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  )
}
