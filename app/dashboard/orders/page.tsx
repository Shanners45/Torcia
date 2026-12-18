"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  ShoppingBag, Clock, CheckCircle2, Package, Truck, PackageCheck, XCircle, ChevronLeft, ChevronRight, Download, ArrowUpDown, CalendarDays,
  Phone, MapPin, CreditCard, Loader2, AlertTriangle, MessageSquare, Copy, ImageIcon, RotateCcw, Ban, History,
  Banknote, Receipt,
} from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { cn, formatMoney, formatDateTime, formatPhone, timeAgo } from "@/lib/utils"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet"
import { parseStoreProfile } from "@/lib/store-settings"
import { Pager } from "@/components/dashboard/pager"
import { EmptyState, FilterSelect, PageHeader, Panel, PanelHead, SearchInput, StatCard, Tabs, Toolbar, btn, downloadCsv, table } from "@/components/dashboard/kit"
import { ListSkeleton, PageHeaderSkeleton, StatCardsSkeleton, Bone } from "@/components/dashboard/skeletons"
import {
  ALLOWED_TRANSITIONS, FULFILMENT_FLOW, NEXT_ACTION_LABEL, STATUS_META, nextFulfilmentStatus, normalizeOrderStatus,
  shortOrderId, type OrderStatus,
} from "@/lib/orders/status"

type Tab = "all" | "pending_payment" | "to_fulfil" | "shipped" | "delivered" | "closed"

const TABS: { key: Tab; label: string; match: (s: OrderStatus) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "pending_payment", label: "Awaiting payment", match: (s) => s === "pending_payment" },
  { key: "to_fulfil", label: "To fulfil", match: (s) => s === "paid" || s === "processing" },
  { key: "shipped", label: "Shipped", match: (s) => s === "shipped" },
  { key: "delivered", label: "Delivered", match: (s) => s === "delivered" },
  { key: "closed", label: "Cancelled & expired", match: (s) => s === "cancelled" || s === "expired" || s === "refunded" },
]

const TONE: Record<string, string> = {
  amber: "bg-amber-50 text-amber-700 ring-amber-200",
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  sky: "bg-sky-50 text-sky-700 ring-sky-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
  slate: "bg-slate-100 text-slate-600 ring-slate-200",
  rose: "bg-rose-50 text-rose-700 ring-rose-200",
}

const STEP_ICON: Record<string, React.ElementType> = {
  pending_payment: Clock, paid: CheckCircle2, processing: Package, shipped: Truck, delivered: PackageCheck,
}

const PAGE_SIZE = 10

const RANGES = [
  { value: "any", label: "Any time" }, { value: "today", label: "Today" }, { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" }, { value: "month", label: "This month" },
] as const
type RangeKey = (typeof RANGES)[number]["value"]
function rangeStart(r: RangeKey): Date | null {
  const now = new Date()
  if (r === "today") return new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (r === "7d") return new Date(now.getTime() - 7 * 86_400_000)
  if (r === "30d") return new Date(now.getTime() - 30 * 86_400_000)
  if (r === "month") return new Date(now.getFullYear(), now.getMonth(), 1)
  return null
}
const METHODS = [
  { value: "all", label: "All payments" }, { value: "dynamic", label: "Dynamic QR" }, { value: "static", label: "Store QR" },
  { value: "wallet", label: "eSewa / Khalti" }, { value: "bank", label: "Bank transfer" }, { value: "cod", label: "Cash on delivery" },
] as const
type MethodKey = (typeof METHODS)[number]["value"]
const METHOD_VALUES: Record<MethodKey, string[] | null> = {
  all: null, dynamic: ["fonepay", "nepalpay"], static: ["static_qr"], wallet: ["esewa", "khalti"], bank: ["bank_transfer"], cod: null,
}
const SORTS = [{ value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }, { value: "amount", label: "Highest amount" }] as const
type SortKey = (typeof SORTS)[number]["value"]

/** Database statuses behind each tab (legacy values included). */
const TAB_STATUSES: Record<Tab, string[] | null> = {
  all: null,
  pending_payment: ["pending_payment", "pending", "new"],
  to_fulfil: ["paid", "processing", "confirmed"],
  shipped: ["shipped"],
  delivered: ["delivered"],
  closed: ["cancelled", "expired", "refunded"],
}

function StatusPill({ status }: { status: OrderStatus }) {
  const meta = STATUS_META[status]
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset", TONE[meta.tone])}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {meta.label}
    </span>
  )
}

function paymentLabel(method?: string | null) {
  if (method === "nepalpay") return "NepalPay QR"
  if (method === "fonepay") return "Fonepay QR"
  if (method === "static_qr") return "Store QR (confirm manually)"
  if (method === "bank_transfer") return "Bank transfer"
  if (method === "esewa") return "eSewa"
  if (method === "khalti") return "Khalti"
  return "Cash on delivery"
}

function parseTxnId(notes?: string | null): string | null {
  if (!notes) return null
  return notes.match(/(?:NepalPay Txn ID|Bank txn):\s*([A-Za-z0-9-]+)/)?.[1] || null
}

function cleanNotes(notes?: string | null): string {
  if (!notes) return ""
  return notes
    .replace(/Payment successfully verified via (background polling|BullMQ)\.\n?/g, "")
    .replace(/(NepalPay|NQR) Txn ID:.*\n?/g, "")
    .replace(/Payment confirmed with (NepalPay|Fonepay)\. Bank txn:.*\n?/g, "")
    .replace(/(NepalPay|Fonepay) QR ref:.*\n?/g, "")
    .replace(/QR ID:.*\n?/g, "")
    .trim()
}

export default function OrdersPage() {
  return (
    <Suspense fallback={null}>
      <OrdersView />
    </Suspense>
  )
}

function OrdersView() {
  const searchParams = useSearchParams()
  const deepLinkId = searchParams.get("o")
  const supabase = useMemo(() => createClient(), [])
  const { merchant, role } = useMerchant()
  const [orders, setOrders] = useState<any[]>([])
  const [summary, setSummary] = useState<{ status: string; amount: number }[]>([])
  const [total, setTotal] = useState(0)
  const [pageLoading, setPageLoading] = useState(true)
  const [extraSelected, setExtraSelected] = useState<any>(null)
  const [products, setProducts] = useState<any[]>([])
  const [defaultNotify, setDefaultNotify] = useState(true)
  useEffect(() => {
    if (!merchant) return
    supabase.from("merchant_settings").select("ai_system_prompt").eq("merchant_id", merchant.id).maybeSingle()
      .then(({ data }) => setDefaultNotify(parseStoreProfile(data?.ai_system_prompt).automations.orderUpdates))
  }, [merchant, supabase])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("all")
  const [query, setQuery] = useState("")
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  useEffect(() => { if (deepLinkId) setSelectedId(deepLinkId) }, [deepLinkId])

  const [range, setRange] = useState<RangeKey>("any")
  const [method, setMethod] = useState<MethodKey>("all")
  const [sort, setSort] = useState<SortKey>("newest")
  const [exporting, setExporting] = useState(false)
  const [debouncedQuery, setDebouncedQuery] = useState("")
  useEffect(() => { const t = setTimeout(() => setDebouncedQuery(query), 300); return () => clearTimeout(t) }, [query])

  // Same filters for the list and for the CSV export.
  const filteredQuery = useCallback((select: string, count?: "exact") => {
    let q = supabase.from("orders").select(select, count ? { count } : undefined).eq("merchant_id", merchant!.id)
    const statuses = TAB_STATUSES[tab]
    if (statuses) q = q.in("status", statuses)
    const term = debouncedQuery.trim().slice(0, 80).replace(/[%,()*\\]/g, " ")
    if (term) q = q.or(`customer_name.ilike.%${term}%,customer_phone.ilike.%${term}%,tracking_number.ilike.%${term}%`)
    const since = rangeStart(range)
    if (since) q = q.gte("created_at", since.toISOString())
    const methods = METHOD_VALUES[method]
    if (methods) q = q.in("payment_method", methods)
    if (method === "cod") q = q.or("payment_method.is.null,payment_method.eq.cod")
    if (sort === "amount") return q.order("amount", { ascending: false })
    return q.order("created_at", { ascending: sort === "oldest" })
  }, [supabase, merchant, tab, debouncedQuery, range, method, sort])

  // Only the current page of orders is loaded; counts and totals come from a two-column summary.
  const fetchOrders = useCallback(async () => {
    if (!merchant) return
    setPageLoading(true)
    const { data, count, error } = await filteredQuery("*", "exact").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
    if (error) setLoadError("We couldn't load your orders. Check your connection and refresh.")
    else { setOrders(data || []); setTotal(count || 0); setLoadError(null) }
    setPageLoading(false)
    setLoading(false)
  }, [merchant, filteredQuery, page])

  const exportCsv = async () => {
    setExporting(true)
    const { data, error } = await filteredQuery("id, created_at, customer_name, customer_phone, customer_address, items, amount, payment_method, status, courier, tracking_number").limit(5000)
    setExporting(false)
    if (error) return toast.error("Couldn't export orders.")
    downloadCsv(`orders-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Order", "Placed", "Customer", "Phone", "Address", "Items", "Amount", "Payment", "Status", "Courier", "Tracking"],
      (data || []).map((o: any) => [shortOrderId(o.id), o.created_at, o.customer_name, o.customer_phone, o.customer_address,
        (Array.isArray(o.items) ? o.items : []).map((i: any) => `${i.name} x${i.quantity || i.qty || 1}`).join("; "),
        o.amount, paymentLabel(o.payment_method), STATUS_META[normalizeOrderStatus(o.status) as OrderStatus]?.label || o.status, o.courier, o.tracking_number]))
  }

  const fetchSummary = useCallback(async () => {
    if (!merchant) return
    const { data } = await supabase.from("orders").select("status, amount").eq("merchant_id", merchant.id).limit(20000)
    setSummary((data as any[]) || [])
  }, [merchant, supabase])

  useEffect(() => { fetchOrders() }, [fetchOrders])

  useEffect(() => {
    if (!merchant) return
    fetchSummary()
    supabase.from("products").select("name, product_tag, image_url").eq("merchant_id", merchant.id)
      .then(({ data }) => setProducts(data || []))

    const channel = supabase
      .channel(`orders_${merchant.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `merchant_id=eq.${merchant.id}` }, (payload) => {
        if (payload.eventType === "INSERT") toast.success(`New order from ${(payload.new as any).customer_name || "a customer"}`)
        if (payload.eventType === "UPDATE") setOrders((prev) => prev.map((o) => (o.id === (payload.new as any).id ? { ...o, ...(payload.new as any) } : o)))
        refreshSoon()
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [merchant, supabase, fetchSummary]) // eslint-disable-line react-hooks/exhaustive-deps

  // Coalesce bursts of realtime events into one refresh.
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestFetch = useRef(fetchOrders)
  latestFetch.current = fetchOrders
  const refreshSoon = () => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current)
    refreshTimer.current = setTimeout(() => { latestFetch.current(); fetchSummary() }, 600)
  }

  /** Best image for an order: stored image, an item image, or the catalog product's image. */
  const imageFor = useCallback((order: any): string | null => {
    if (order.product_image_url) return order.product_image_url
    const items: any[] = Array.isArray(order.items) ? order.items : []
    for (const it of items) {
      if (it.image_url) return it.image_url
      const tag = String(it.product_tag || order.product_tag || "").toLowerCase()
      const match = products.find((p) =>
        (tag && String(p.product_tag || "").toLowerCase() === tag) ||
        (it.name && p.name?.toLowerCase() === String(it.name).toLowerCase()))
      if (match?.image_url) return match.image_url
    }
    return null
  }, [products])

  const withStatus = useMemo(() => orders.map((o) => ({ ...o, _status: normalizeOrderStatus(o.status) as OrderStatus })), [orders])

  const summaryWithStatus = useMemo(() => summary.map((o) => ({ ...o, _status: normalizeOrderStatus(o.status) as OrderStatus })), [summary])

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: 0, pending_payment: 0, to_fulfil: 0, shipped: 0, delivered: 0, closed: 0 }
    for (const o of summaryWithStatus) for (const t of TABS) if (t.match(o._status)) c[t.key]++
    return c
  }, [summaryWithStatus])

  const stats = useMemo(() => {
    const paidLike: OrderStatus[] = ["paid", "processing", "shipped", "delivered"]
    const revenue = summaryWithStatus.filter((o) => paidLike.includes(o._status)).reduce((s, o) => s + Number(o.amount || 0), 0)
    const awaiting = summaryWithStatus.filter((o) => o._status === "pending_payment")
    return {
      revenue,
      awaitingCount: awaiting.length,
      awaitingAmount: awaiting.reduce((s, o) => s + Number(o.amount || 0), 0),
      toFulfil: counts.to_fulfil,
      delivered: counts.delivered,
    }
  }, [summaryWithStatus, counts])

  const pageItems = withStatus
  useEffect(() => { setPage(1) }, [tab, debouncedQuery, range, method, sort])

  // A deep-linked order may not be on the current page: load it on its own.
  useEffect(() => {
    if (!selectedId || orders.some((o) => o.id === selectedId)) { setExtraSelected(null); return }
    supabase.from("orders").select("*").eq("id", selectedId).maybeSingle().then(({ data }) => setExtraSelected(data))
  }, [selectedId, orders, supabase])

  const selectedRaw = withStatus.find((o) => o.id === selectedId) || (extraSelected ? { ...extraSelected, _status: normalizeOrderStatus(extraSelected.status) as OrderStatus } : null)
  const selected = selectedRaw

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <StatCardsSkeleton count={4} />
        <Bone className="h-10 w-[560px] rounded-xl" />
        <ListSkeleton rows={6} />
      </div>
    )
  }

  const filtered = !!query || range !== "any" || method !== "all"
  return (
    <div className="space-y-5">
      <PageHeader title="Orders" description="Track payments, pack, ship and deliver. Customers are messaged automatically at each step."
        actions={<button onClick={exportCsv} disabled={exporting || total === 0} className={btn.secondary}>{exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Export</button>} />

      {loadError && (
        <div className="flex items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {loadError}
          <button onClick={fetchOrders} className="ml-auto font-semibold underline">Retry</button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={Banknote} tone="green" label="Collected revenue" value={formatMoney(stats.revenue)} sub="Paid, packing, shipped and delivered" />
        <StatCard icon={Clock} tone="amber" label="Awaiting payment" value={stats.awaitingCount.toLocaleString()} sub={`${formatMoney(stats.awaitingAmount)} outstanding`} onClick={() => setTab("pending_payment")} active={tab === "pending_payment"} />
        <StatCard icon={Package} tone="indigo" label="To fulfil" value={stats.toFulfil.toLocaleString()} sub="Paid orders to pack and ship" onClick={() => setTab("to_fulfil")} active={tab === "to_fulfil"} />
        <StatCard icon={PackageCheck} tone="green" label="Delivered" value={stats.delivered.toLocaleString()} sub="Completed orders" onClick={() => setTab("delivered")} active={tab === "delivered"} />
      </div>

      <Tabs value={tab} onChange={setTab} options={TABS.map((t) => ({ value: t.key, label: t.label, count: counts[t.key] }))} />

      <Toolbar right={<FilterSelect label="Sort orders" value={sort} onChange={setSort} options={[...SORTS]} icon={ArrowUpDown} />}>
        <SearchInput value={query} onChange={setQuery} placeholder="Search name, phone or tracking no." />
        <FilterSelect label="Date" value={range} onChange={setRange} options={[...RANGES]} icon={CalendarDays} />
        <FilterSelect label="Payment method" value={method} onChange={setMethod} options={[...METHODS]} icon={CreditCard} />
        {filtered && <button onClick={() => { setQuery(""); setRange("any"); setMethod("all") }} className={btn.ghost}>Clear filters</button>}
      </Toolbar>

      <Panel>
        <PanelHead title={`${total.toLocaleString()} order${total === 1 ? "" : "s"}`} right={filtered ? "Filtered" : undefined} />
        {pageLoading ? (
          <div className="space-y-3 p-5">{Array.from({ length: 6 }).map((_, i) => <Bone key={i} className="h-12 w-full" />)}</div>
        ) : pageItems.length === 0 ? (
          <EmptyState icon={ShoppingBag} title={filtered ? "No orders match these filters" : "No orders here yet"}
            body={filtered ? "Try a different search, date or payment method." : "When customers confirm an order in chat, it appears here automatically."} />
        ) : (
          <div className={table.wrap}>
            <table className={cn(table.table, "min-w-[760px]")}>
              <thead><tr className={table.headRow}>
                <th className={table.th}>Order</th><th className={table.th}>Customer</th><th className={table.th}>Amount</th>
                <th className={table.th}>Status</th><th className={cn(table.th, "text-right")}>Placed</th>
              </tr></thead>
              <tbody className={table.body}>
                {pageItems.map((o) => {
                  const img = imageFor(o)
                  const items: any[] = Array.isArray(o.items) ? o.items : []
                  const itemText = items.length ? items.map((i) => `${i.name}${(i.quantity || i.qty) > 1 ? ` ×${i.quantity || i.qty}` : ""}`).join(", ") : "No items recorded"
                  return (
                    <tr key={o.id} onClick={() => setSelectedId(o.id)} className={cn(table.row, "cursor-pointer")}>
                      <td className={table.td}>
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                            {img ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={img} alt="" loading="lazy" className="h-full w-full object-cover" />
                            ) : <div className="flex h-full w-full items-center justify-center"><ImageIcon className="h-4 w-4 text-slate-300" /></div>}
                          </div>
                          <div className="min-w-0 max-w-[280px]">
                            <p className="truncate font-semibold text-slate-900">{itemText}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-400">#{shortOrderId(o.id)}{o.product_tag ? ` · #${o.product_tag}` : ""}</p>
                          </div>
                        </div>
                      </td>
                      <td className={table.td}>
                        <p className="truncate font-medium text-slate-800">{o.customer_name || "Customer"}</p>
                        <p className="truncate text-[12px] text-slate-400">{o.customer_phone ? formatPhone(o.customer_phone) : "No phone"}</p>
                      </td>
                      <td className={table.td}>
                        <p className="font-semibold text-slate-900">{formatMoney(o.amount)}</p>
                        <p className="text-[11px] text-slate-400">{paymentLabel(o.payment_method)}</p>
                      </td>
                      <td className={table.td}>
                        <StatusPill status={o._status} />
                        {o._status === "pending_payment" && o.abandoned_cart_notified && <span className="mt-1 block text-[10px] font-semibold text-amber-600">Reminder sent</span>}
                        {o._status === "pending_payment" && /payment screenshot/i.test(o.notes || "") && <span className="mt-1 block text-[10px] font-semibold text-rose-600">Screenshot to verify</span>}
                      </td>
                      <td className={cn(table.td, "whitespace-nowrap text-right text-[12px] text-slate-500")} title={formatDateTime(o.created_at)}>{timeAgo(o.created_at)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} total={total} pageSize={PAGE_SIZE} onPage={setPage} />
      </Panel>

      <OrderDrawer
        order={selected}
        image={selected ? imageFor(selected) : null}
        canRefund={role !== "order_manager"}
        defaultNotify={defaultNotify}
        onClose={() => setSelectedId(null)}
        onUpdated={(o) => { setOrders((prev) => prev.map((x) => (x.id === o.id ? { ...x, ...o } : x))); setExtraSelected((x: any) => (x && x.id === o.id ? { ...x, ...o } : x)); fetchSummary() }}
      />
    </div>
  )
}

function OrderDrawer({ order, image, canRefund, defaultNotify, onClose, onUpdated }: {
  order: (any & { _status: OrderStatus }) | null
  image: string | null
  canRefund: boolean
  defaultNotify: boolean
  onClose: () => void
  onUpdated: (o: any) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [events, setEvents] = useState<any[] | null>(null)
  const [busy, setBusy] = useState<OrderStatus | null>(null)
  const [notify, setNotify] = useState(true)
  const [courier, setCourier] = useState("")
  const [tracking, setTracking] = useState("")
  const [mode, setMode] = useState<null | "cancel" | "refund">(null)
  const [reason, setReason] = useState("")
  const [checking, setChecking] = useState(false)

  const checkPayment = async () => {
    if (!order) return
    setChecking(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/verify-payment`, { method: "POST" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(data.error || "Couldn't check the payment."); return }
      if (data.result === "paid") {
        toast.success(data.message)
        const { data: fresh } = await supabase.from("orders").select("*").eq("id", order.id).maybeSingle()
        if (fresh) onUpdated(fresh)
      } else if (data.result === "review") toast.warning(data.message)
      else toast.info(data.message || "No payment yet.")
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    if (!order) return
    setEvents(null); setMode(null); setReason(""); setNotify(defaultNotify)
    setCourier(order.courier_name || ""); setTracking(order.tracking_number || "")
    supabase.from("order_events").select("*").eq("order_id", order.id).order("created_at", { ascending: false })
      .then(({ data, error }) => setEvents(error ? [] : data || []))
  }, [order?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!order) return <Sheet open={false} onOpenChange={onClose}><SheetContent /></Sheet>

  const status: OrderStatus = order._status
  const next = nextFulfilmentStatus(status)
  const allowed = ALLOWED_TRANSITIONS[status]
  const items: any[] = Array.isArray(order.items) ? order.items : []
  const txnId = parseTxnId(order.notes)
  const notes = cleanNotes(order.notes)
  const stepIndex = FULFILMENT_FLOW.indexOf(status)
  // Automatic-QR orders are confirmed by the bank only; manual confirmation is for static QR / cash / bank transfer.
  const autoQr = ["nepalpay", "fonepay"].includes(String(order.payment_method || ""))

  const change = async (to: OrderStatus) => {
    setBusy(to)
    try {
      const res = await fetch(`/api/orders/${order.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: to,
          notifyCustomer: notify,
          courierName: to === "shipped" ? courier || undefined : undefined,
          trackingNumber: to === "shipped" ? tracking || undefined : undefined,
          reason: to === "cancelled" || to === "refunded" ? reason || undefined : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) { toast.error(data.error || "Couldn't update the order."); return }
      onUpdated(data.order)
      setMode(null); setReason("")
      const label = STATUS_META[to].label
      if (notify && data.customerNotified) toast.success(`Order marked "${label}" and customer notified on WhatsApp`)
      else if (notify && data.notifyError) toast.warning(`Order marked "${label}", but the WhatsApp message failed: ${data.notifyError}`)
      else toast.success(`Order marked "${label}"`)
      supabase.from("order_events").select("*").eq("order_id", order.id).order("created_at", { ascending: false })
        .then(({ data: ev, error }) => setEvents(error ? [] : ev || []))
    } catch {
      toast.error("Network error. Your change wasn't saved.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <Sheet open={!!order} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto border-l border-slate-100 p-0 sm:max-w-[520px]">
        <SheetHeader className="border-b border-slate-100 px-6 py-5">
          <div className="flex items-center gap-2">
            <SheetTitle className="text-[18px] font-black text-slate-900">Order #{shortOrderId(order.id)}</SheetTitle>
            <button
              onClick={() => { navigator.clipboard.writeText(order.id); toast.success("Order ID copied") }}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Copy order ID"
            ><Copy className="h-3.5 w-3.5" /></button>
            <span className="ml-auto"><StatusPill status={status} /></span>
          </div>
          <SheetDescription className="text-[12px] text-slate-500">Placed {formatDateTime(order.created_at)} via {order.platform || "WhatsApp"}</SheetDescription>
        </SheetHeader>

        <div className="space-y-6 px-6 py-5">
          {/* Progress */}
          {stepIndex >= 0 ? (
            <ol className="flex items-start">
              {FULFILMENT_FLOW.map((s, i) => {
                const Icon = STEP_ICON[s]
                const done = i <= stepIndex
                return (
                  <li key={s} className="flex flex-1 flex-col items-center text-center">
                    <div className="flex w-full items-center">
                      <span className={cn("h-0.5 flex-1", i === 0 ? "opacity-0" : done ? "bg-indigo-500" : "bg-slate-200")} />
                      <span className={cn("flex h-8 w-8 items-center justify-center rounded-full ring-4 ring-white transition",
                        done ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-400")}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className={cn("h-0.5 flex-1", i === FULFILMENT_FLOW.length - 1 ? "opacity-0" : i < stepIndex ? "bg-indigo-500" : "bg-slate-200")} />
                    </div>
                    <span className={cn("mt-1.5 text-[10px] font-semibold", done ? "text-slate-800" : "text-slate-400")}>{STATUS_META[s].short}</span>
                  </li>
                )
              })}
            </ol>
          ) : (
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[13px] text-slate-600">
              {status === "expired" ? <Clock className="mt-0.5 h-4 w-4 text-rose-500" /> : <Ban className="mt-0.5 h-4 w-4 text-slate-500" />}
              <div>
                <p className="font-semibold text-slate-800">{STATUS_META[status].label}</p>
                {order.cancel_reason && <p className="mt-0.5">Reason: {order.cancel_reason}</p>}
                {status === "expired" && <p className="mt-0.5">The customer didn't pay before the QR expired. You can reopen it if they still want to buy.</p>}
              </div>
            </div>
          )}

          {/* Screenshot warning */}
          {status === "pending_payment" && /payment screenshot/i.test(order.notes || "") && (
            <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[12px] text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>The customer sent a payment screenshot. Screenshots can be edited, so check that the money actually arrived in your NepalPay/Fonepay or bank account before confirming payment.</p>
            </div>
          )}

          {/* Items */}
          <section>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Items</h3>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-100">
              {items.length === 0 && <p className="p-4 text-[13px] text-slate-500">No item details were recorded for this order.</p>}
              {items.map((it, i) => (
                <div key={i} className="flex items-center gap-3 p-3">
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                    {(it.image_url || (i === 0 && image)) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={it.image_url || image!} alt="" className="h-full w-full object-cover" />
                    ) : <div className="flex h-full items-center justify-center"><ImageIcon className="h-4 w-4 text-slate-300" /></div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-slate-900">{it.name || it.code || "Item"}</p>
                    <p className="text-[11px] text-slate-500">
                      {[it.size && `Size ${it.size}`, it.color && it.color, it.product_tag && `#${it.product_tag}`].filter(Boolean).join(" · ") || "—"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[13px] font-semibold text-slate-900">{formatMoney(Number(it.price || 0) * Number(it.quantity || it.qty || 1))}</p>
                    <p className="text-[11px] text-slate-500">{it.quantity || it.qty || 1} × {formatMoney(it.price)}</p>
                  </div>
                </div>
              ))}
              <div className="flex items-center justify-between bg-slate-50/70 p-3">
                <span className="text-[13px] font-semibold text-slate-600">Total</span>
                <span className="text-[16px] font-black text-slate-900">{formatMoney(order.amount)}</span>
              </div>
            </div>
          </section>

          {/* Customer */}
          <section className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-100 p-3.5">
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Customer</h3>
              <p className="text-[14px] font-semibold text-slate-900">{order.customer_name || "Customer"}</p>
              {order.customer_phone && (
                <a href={`tel:${order.customer_phone}`} className="mt-1 flex items-center gap-1.5 text-[12px] text-slate-600 hover:text-indigo-600">
                  <Phone className="h-3.5 w-3.5" /> {formatPhone(order.customer_phone)}
                </a>
              )}
              <p className="mt-1 flex items-start gap-1.5 text-[12px] text-slate-600">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {order.delivery_address || <span className="italic text-slate-400">No delivery address yet</span>}
              </p>
              {order.conversation_id && (
                <a href={`/dashboard/inbox?c=${order.conversation_id}`} className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-indigo-600 hover:underline">
                  <MessageSquare className="h-3.5 w-3.5" /> Open chat
                </a>
              )}
            </div>
            <div className="rounded-xl border border-slate-100 p-3.5">
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Payment</h3>
              <p className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-900"><CreditCard className="h-3.5 w-3.5 text-slate-400" /> {paymentLabel(order.payment_method)}</p>
              <p className="mt-1 text-[12px] text-slate-600">Status: <span className="font-semibold capitalize">{(order.payment_status || "pending").replace("_", " ")}</span></p>
              {txnId && <p className="mt-1 break-all font-mono text-[11px] text-slate-500">Txn {txnId}</p>}
              {order.paid_at && <p className="mt-1 text-[11px] text-slate-500">Paid {formatDateTime(order.paid_at)}</p>}
              {status === "pending_payment" && ["nepalpay", "fonepay"].includes(order.payment_method) && (
                <button onClick={checkPayment} disabled={checking}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-[11px] font-bold text-indigo-600 hover:bg-indigo-100 disabled:opacity-50">
                  {checking ? <Loader2 className="h-3 w-3 animate-spin" /> : <CreditCard className="h-3 w-3" />} Check payment with bank
                </button>
              )}
            </div>
          </section>

          {(order.courier_name || order.tracking_number) && (
            <section className="rounded-xl border border-sky-100 bg-sky-50/50 p-3.5 text-[12px] text-sky-900">
              <p className="flex items-center gap-1.5 font-semibold"><Truck className="h-3.5 w-3.5" /> {order.courier_name || "Courier"}</p>
              {order.tracking_number && <p className="mt-1 font-mono">Tracking: {order.tracking_number}</p>}
            </section>
          )}

          {notes && (
            <section>
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Notes</h3>
              <p className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-[12px] leading-relaxed text-slate-600">{notes}</p>
            </section>
          )}

          {/* Actions */}
          {allowed.length > 0 && (
            <section className="space-y-3 rounded-2xl border border-slate-200 p-4">
              <h3 className="text-[13px] font-bold text-slate-900">Next step</h3>

              {next === "shipped" && (
                <div className="grid grid-cols-2 gap-2">
                  <input value={courier} onChange={(e) => setCourier(e.target.value)} maxLength={80} placeholder="Courier (e.g. Pathao)"
                    className="rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50" />
                  <input value={tracking} onChange={(e) => setTracking(e.target.value)} maxLength={80} placeholder="Tracking no. (optional)"
                    className="rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50" />
                </div>
              )}

              {mode && (
                <div className="space-y-2">
                  <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2}
                    placeholder={mode === "cancel" ? "Reason for cancelling (sent to the customer)" : "Refund note (optional)"}
                    className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-50" />
                  <div className="flex gap-2">
                    <button onClick={() => { setMode(null); setReason("") }} className="flex-1 rounded-lg bg-slate-100 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-200">Keep order</button>
                    <button
                      onClick={() => change(mode === "cancel" ? "cancelled" : "refunded")}
                      disabled={!!busy || (mode === "cancel" && !reason.trim())}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-rose-600 py-2 text-[13px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "cancel" ? "Cancel order" : "Confirm refund"}
                    </button>
                  </div>
                </div>
              )}

              {!mode && (
                <div className="flex flex-col gap-2">
                  {status === "pending_payment" && autoQr && (
                    <p className="rounded-xl bg-slate-50 px-3 py-2 text-[12px] text-slate-500">Paid by automatic QR: Torcia confirms it with the bank. Use "Check payment with bank" above if it's taking long.</p>
                  )}
                  {next && allowed.includes(next) && !(status === "pending_payment" && (autoQr || !canRefund)) && (
                    <button onClick={() => change(next)} disabled={!!busy}
                      className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-[13px] font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60">
                      {busy === next ? <Loader2 className="h-4 w-4 animate-spin" /> : NEXT_ACTION_LABEL[status]}
                    </button>
                  )}
                  {status === "paid" && allowed.includes("shipped") && (
                    <button onClick={() => change("shipped")} disabled={!!busy}
                      className="rounded-xl border border-slate-200 py-2 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60">
                      Skip packing, mark as shipped
                    </button>
                  )}
                  {status === "expired" && (
                    <button onClick={() => change("pending_payment")} disabled={!!busy}
                      className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 py-2.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                      <RotateCcw className="h-4 w-4" /> Reopen order
                    </button>
                  )}
                  <div className="flex gap-2">
                    {allowed.includes("cancelled") && (
                      <button onClick={() => setMode("cancel")} className="flex-1 rounded-xl py-2 text-[12px] font-semibold text-rose-600 hover:bg-rose-50">Cancel order</button>
                    )}
                    {allowed.includes("refunded") && canRefund && (
                      <button onClick={() => setMode("refund")} className="flex-1 rounded-xl py-2 text-[12px] font-semibold text-slate-600 hover:bg-slate-100">Mark refunded</button>
                    )}
                  </div>
                </div>
              )}

              {order.platform === "whatsapp" && (
                <label className="flex cursor-pointer items-center gap-2 border-t border-slate-100 pt-3 text-[12px] text-slate-600">
                  <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="h-4 w-4 rounded border-slate-300 accent-indigo-600" />
                  Message the customer on WhatsApp about this update
                </label>
              )}
            </section>
          )}

          {/* History */}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400"><History className="h-3.5 w-3.5" /> History</h3>
            {events === null ? (
              <div className="space-y-2"><Bone className="h-4 w-2/3" /><Bone className="h-4 w-1/2" /></div>
            ) : (
              <ol className="relative space-y-3 border-l border-slate-200 pl-4">
                {events.map((e) => (
                  <li key={e.id} className="text-[12px]">
                    <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-indigo-500 ring-2 ring-white" />
                    <p className="font-semibold text-slate-800">{STATUS_META[normalizeOrderStatus(e.to_status)].label}
                      {e.customer_notified && <span className="ml-1.5 font-normal text-emerald-600">· customer notified</span>}</p>
                    <p className="text-slate-500">{formatDateTime(e.created_at)}{e.actor_type !== "user" ? ` · ${e.actor_type}` : ""}</p>
                    {e.note && <p className="mt-0.5 text-slate-600">{e.note}</p>}
                  </li>
                ))}
                <li className="text-[12px]">
                  <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-slate-300 ring-2 ring-white" />
                  <p className="flex items-center gap-1 font-semibold text-slate-800"><Receipt className="h-3.5 w-3.5" /> Order placed</p>
                  <p className="text-slate-500">{formatDateTime(order.created_at)}</p>
                </li>
              </ol>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  )
}
