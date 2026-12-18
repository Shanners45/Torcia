"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  Ticket, Download, CheckCircle2, ChevronLeft, ChevronRight, Loader2, MessageSquare, ShoppingBag, AlertTriangle,
  Clock, Hourglass, CircleDot, Archive, Flag,
} from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { cn, formatMoney, formatDateTime, formatPhone, timeAgo } from "@/lib/utils"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet"
import { Bone, PageHeaderSkeleton, StatCardsSkeleton, TableSkeleton } from "@/components/dashboard/skeletons"
import { STATUS_META, normalizeOrderStatus, shortOrderId } from "@/lib/orders/status"
import { Pager } from "@/components/dashboard/pager"
import { Badge, EmptyState, FilterSelect, PageHeader, Panel, PanelHead, SearchInput, StatCard, Tabs, Toolbar, btn, downloadCsv, table, type Tone } from "@/components/dashboard/kit"

type TicketStatus = "open" | "in_progress" | "waiting_customer" | "resolved" | "closed"
type Priority = "low" | "medium" | "high" | "urgent"

const STATUS: Record<TicketStatus, { label: string; cls: string; icon: React.ElementType; tone: Tone }> = {
  open: { label: "Open", cls: "bg-amber-50 text-amber-700 ring-amber-200", icon: CircleDot, tone: "amber" },
  in_progress: { label: "In progress", cls: "bg-indigo-50 text-indigo-700 ring-indigo-200", icon: Clock, tone: "indigo" },
  waiting_customer: { label: "Waiting on customer", cls: "bg-sky-50 text-sky-700 ring-sky-200", icon: Hourglass, tone: "blue" },
  resolved: { label: "Resolved", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200", icon: CheckCircle2, tone: "green" },
  closed: { label: "Closed", cls: "bg-slate-100 text-slate-600 ring-slate-200", icon: Archive, tone: "slate" },
}
const PRIORITY: Record<Priority, { label: string; cls: string; tone: Tone }> = {
  urgent: { label: "Urgent", cls: "bg-rose-600 text-white", tone: "rose" },
  high: { label: "High", cls: "bg-rose-50 text-rose-700", tone: "rose" },
  medium: { label: "Medium", cls: "bg-amber-50 text-amber-700", tone: "amber" },
  low: { label: "Low", cls: "bg-slate-100 text-slate-600", tone: "slate" },
}
const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 }

type View = "active" | "open" | "in_progress" | "waiting_customer" | "done"
const VIEWS: { key: View; label: string; match: (s: TicketStatus) => boolean }[] = [
  { key: "active", label: "All active", match: (s) => s !== "resolved" && s !== "closed" },
  { key: "open", label: "Open", match: (s) => s === "open" },
  { key: "in_progress", label: "In progress", match: (s) => s === "in_progress" },
  { key: "waiting_customer", label: "Waiting on customer", match: (s) => s === "waiting_customer" },
  { key: "done", label: "Resolved & closed", match: (s) => s === "resolved" || s === "closed" },
]

const RESOLUTION_PRESETS = ["Refund processed", "Item replaced", "Re-delivered", "Resolved over chat"]
const PAGE_SIZE = 10
const VIEW_STATUSES: Record<View, string[]> = {
  active: ["open", "in_progress", "waiting_customer"],
  open: ["open"],
  in_progress: ["in_progress"],
  waiting_customer: ["waiting_customer"],
  done: ["resolved", "closed"],
}
const ticketNo = (id: string) => `#${id.substring(0, 8).toUpperCase()}`
const asStatus = (s: string): TicketStatus => (s in STATUS ? (s as TicketStatus) : "open")
const asPriority = (p: string | null): Priority => (p && p in PRIORITY ? (p as Priority) : "medium")

export default function TicketsPage() {
  return (
    <Suspense fallback={null}>
      <TicketsView />
    </Suspense>
  )
}

function TicketsView() {
  const searchParams = useSearchParams()
  const deepLinkId = searchParams.get("t")
  const supabase = useMemo(() => createClient(), [])
  const { merchant } = useMerchant()
  const [tickets, setTickets] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<View>("active")
  const [priority, setPriority] = useState<"all" | Priority>("all")
  const [query, setQuery] = useState("")
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  useEffect(() => { if (deepLinkId) setSelectedId(deepLinkId) }, [deepLinkId])

  const [summary, setSummary] = useState<{ status: string; priority: string | null }[]>([])
  const [total, setTotal] = useState(0)
  const [pageLoading, setPageLoading] = useState(true)
  const [extraSelected, setExtraSelected] = useState<any>(null)
  const [debounced, setDebounced] = useState("")
  useEffect(() => { const t = setTimeout(() => setDebounced(query), 300); return () => clearTimeout(t) }, [query])

  // One page at a time from the server; counts come from a lightweight two-column summary.
  const fetchTickets = useCallback(async () => {
    if (!merchant) return
    setPageLoading(true)
    let q = supabase.from("tickets")
      .select("*, contact:contacts(id, name, phone), order:orders(id, status, amount, items)", { count: "exact" })
      .eq("merchant_id", merchant.id).in("status", VIEW_STATUSES[view])
    if (priority !== "all") q = q.eq("priority", priority)
    const term = debounced.trim().slice(0, 80).replace(/[%,()*\\]/g, " ")
    if (term) q = q.or(`title.ilike.%${term}%,description.ilike.%${term}%`)
    const { data, count, error } = await q.order("created_at", { ascending: view !== "done" }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
    if (error) toast.error("Couldn't load tickets.")
    // Within a page, most urgent first.
    const rows = (data || []).sort((a: any, b: any) => view === "done" ? 0 : PRIORITY_RANK[asPriority(a.priority)] - PRIORITY_RANK[asPriority(b.priority)])
    setTickets(rows)
    setTotal(count || 0)
    setPageLoading(false)
    setLoading(false)
  }, [merchant, supabase, view, priority, debounced, page])

  const fetchSummary = useCallback(async () => {
    if (!merchant) return
    const { data } = await supabase.from("tickets").select("status, priority").eq("merchant_id", merchant.id).limit(20000)
    setSummary((data as any[]) || [])
  }, [merchant, supabase])

  useEffect(() => { fetchTickets() }, [fetchTickets])
  const latest = useRef(fetchTickets)
  latest.current = fetchTickets
  useEffect(() => {
    if (!merchant) return
    fetchSummary()
    const ch = supabase.channel(`tickets_${merchant.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "tickets", filter: `merchant_id=eq.${merchant.id}` }, () => { latest.current(); fetchSummary() })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [merchant, supabase, fetchSummary])

  const counts = useMemo(() => {
    const c = Object.fromEntries(VIEWS.map((v) => [v.key, 0])) as Record<View, number>
    for (const t of summary) for (const v of VIEWS) if (v.match(asStatus(t.status))) c[v.key]++
    return c
  }, [summary])

  const urgentCount = summary.filter((t) => ["urgent", "high"].includes(asPriority(t.priority)) && !["resolved", "closed"].includes(t.status)).length

  useEffect(() => { setPage(1) }, [view, priority, debounced])
  const pageItems = tickets
  useEffect(() => {
    if (!selectedId || tickets.some((t) => t.id === selectedId)) { setExtraSelected(null); return }
    supabase.from("tickets").select("*, contact:contacts(id, name, phone), order:orders(id, status, amount, items)").eq("id", selectedId).maybeSingle()
      .then(({ data }) => setExtraSelected(data))
  }, [selectedId, tickets, supabase])
  const selected = tickets.find((t) => t.id === selectedId) || extraSelected || null

  if (loading) {
    return <div className="space-y-6"><PageHeaderSkeleton /><StatCardsSkeleton count={4} /><TableSkeleton rows={6} cols={6} /></div>
  }

  const filtered = !!query || priority !== "all"
  const exportCsv = async () => {
    let q = supabase.from("tickets").select("id, title, description, status, priority, created_at, resolved_at, contact:contacts(name, phone)")
      .eq("merchant_id", merchant!.id).in("status", VIEW_STATUSES[view])
    if (priority !== "all") q = q.eq("priority", priority)
    const term = debounced.trim().slice(0, 80).replace(/[%,()*\\]/g, " ")
    if (term) q = q.or(`title.ilike.%${term}%,description.ilike.%${term}%`)
    const { data, error } = await q.order("created_at", { ascending: false }).limit(5000)
    if (error) return toast.error("Couldn't export tickets.")
    downloadCsv(`tickets-${new Date().toISOString().slice(0, 10)}.csv`, ["Ticket", "Title", "Customer", "Phone", "Priority", "Status", "Opened", "Resolved", "Details"],
      (data || []).map((t: any) => [ticketNo(t.id), t.title, t.contact?.name, t.contact?.phone, PRIORITY[asPriority(t.priority)].label, STATUS[asStatus(t.status)].label, t.created_at, t.resolved_at, t.description]))
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Support tickets" description="Customer issues raised from the inbox. Most urgent first."
        actions={<button onClick={exportCsv} disabled={total === 0} className={btn.secondary}><Download className="h-4 w-4" /> Export</button>} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={CircleDot} tone="amber" label="Open" value={counts.open.toLocaleString()} sub="Not picked up yet" onClick={() => setView("open")} active={view === "open"} />
        <StatCard icon={Clock} tone="indigo" label="In progress" value={counts.in_progress.toLocaleString()} sub="Someone is on it" onClick={() => setView("in_progress")} active={view === "in_progress"} />
        <StatCard icon={Flag} tone="rose" label="High priority" value={urgentCount.toLocaleString()} sub="Urgent and high, still active" onClick={() => { setView("active"); setPriority("high") }} active={view === "active" && priority === "high"} />
        <StatCard icon={CheckCircle2} tone="green" label="Resolved" value={counts.done.toLocaleString()} sub="Resolved and closed" onClick={() => setView("done")} active={view === "done"} />
      </div>

      <Tabs value={view} onChange={setView} options={VIEWS.map((v) => ({ value: v.key, label: v.label, count: counts[v.key] }))} />

      <Toolbar>
        <SearchInput value={query} onChange={setQuery} placeholder="Search title or details" />
        <FilterSelect label="Priority" value={priority} onChange={setPriority} icon={Flag}
          options={[{ value: "all", label: "All priorities" }, ...(Object.keys(PRIORITY) as Priority[]).map((p) => ({ value: p, label: PRIORITY[p].label }))]} />
        {filtered && <button onClick={() => { setQuery(""); setPriority("all") }} className={btn.ghost}>Clear filters</button>}
      </Toolbar>

      <Panel>
        <PanelHead title={`${total.toLocaleString()} ticket${total === 1 ? "" : "s"}`} right={filtered ? "Filtered" : undefined} />
        {pageLoading ? (
          <div className="space-y-3 p-5">{Array.from({ length: 6 }).map((_, i) => <Bone key={i} className="h-11 w-full" />)}</div>
        ) : pageItems.length === 0 ? (
          <EmptyState icon={Ticket} title={filtered ? "No tickets match these filters" : view === "done" ? "No resolved tickets yet" : "No active tickets"}
            body="Create tickets from a customer's chat in the Inbox." />
        ) : (
          <div className={table.wrap}>
            <table className={cn(table.table, "min-w-[760px]")}>
              <thead><tr className={table.headRow}>
                <th className={table.th}>Ticket</th><th className={table.th}>Customer</th><th className={table.th}>Priority</th>
                <th className={table.th}>Order</th><th className={table.th}>Status</th><th className={cn(table.th, "text-right")}>Age</th>
              </tr></thead>
              <tbody className={table.body}>
                {pageItems.map((t) => {
                  const st = STATUS[asStatus(t.status)]; const pr = PRIORITY[asPriority(t.priority)]
                  return (
                    <tr key={t.id} onClick={() => setSelectedId(t.id)} className={cn(table.row, "cursor-pointer")}>
                      <td className={cn(table.td, "max-w-[320px]")}>
                        <p className="truncate font-semibold text-slate-900">{t.title}</p>
                        <p className="mt-0.5 truncate text-[12px] text-slate-400"><span className="font-mono">{ticketNo(t.id)}</span>{t.description ? ` · ${t.description}` : ""}</p>
                      </td>
                      <td className={table.td}>
                        <p className="font-medium text-slate-800">{t.contact?.name || "Customer"}</p>
                        <p className="text-[12px] text-slate-400">{t.contact?.phone ? formatPhone(t.contact.phone) : ""}</p>
                      </td>
                      <td className={table.td}><Badge tone={pr.tone}>{pr.label}</Badge></td>
                      <td className={cn(table.td, "text-[12px] text-slate-600")}>{t.order ? <span className="font-mono">#{shortOrderId(t.order.id)}</span> : <span className="text-slate-300">—</span>}</td>
                      <td className={table.td}><Badge dot tone={st.tone}>{st.label}</Badge></td>
                      <td className={cn(table.td, "whitespace-nowrap text-right text-[12px] text-slate-500")} title={formatDateTime(t.created_at)}>{timeAgo(t.created_at)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} total={total} pageSize={PAGE_SIZE} onPage={setPage} />
      </Panel>

      <TicketDrawer ticket={selected} onClose={() => setSelectedId(null)}
        onChanged={(patch) => { setTickets((prev) => prev.map((t) => (t.id === selected?.id ? { ...t, ...patch } : t))); setExtraSelected((x: any) => (x && x.id === selected?.id ? { ...x, ...patch } : x)); fetchSummary() }} />
    </div>
  )
}

function TicketDrawer({ ticket, onClose, onChanged }: { ticket: any | null; onClose: () => void; onChanged: (patch: any) => void }) {
  const supabase = useMemo(() => createClient(), [])
  const [busy, setBusy] = useState(false)
  const [resolution, setResolution] = useState("")
  const [notify, setNotify] = useState(true)
  const [conversationId, setConversationId] = useState<string | null>(null)

  useEffect(() => {
    if (!ticket) return
    setResolution(ticket.resolution_notes || ""); setNotify(true)
    if (ticket.conversation_id) { setConversationId(ticket.conversation_id); return }
    setConversationId(null)
    if (ticket.contact_id) {
      supabase.from("conversations").select("id").eq("contact_id", ticket.contact_id).order("last_message_at", { ascending: false }).limit(1).maybeSingle()
        .then(({ data }) => setConversationId(data?.id || null))
    }
  }, [ticket?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!ticket) return <Sheet open={false} onOpenChange={onClose}><SheetContent /></Sheet>

  const status = asStatus(ticket.status)
  const isDone = status === "resolved" || status === "closed"

  const notifyCustomer = async (text: string) => {
    if (!conversationId) return { ok: false, error: "No chat found for this customer" }
    const res = await fetch("/api/messages/send", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversation_id: conversationId, content: text }),
    })
    const data = await res.json().catch(() => ({}))
    return res.ok ? { ok: true } : { ok: false, error: data.error || "Message failed" }
  }

  const update = async (patch: Record<string, unknown>, opts?: { message?: string; success: string }) => {
    setBusy(true)
    const fullPatch = { ...patch, updated_at: new Date().toISOString() }
    let { error } = await supabase.from("tickets").update(fullPatch).eq("id", ticket.id)
    if (error && /column|schema cache/i.test(error.message)) {
      // Migration 20261128 not applied yet: retry without the new columns.
      const { updated_at, resolved_at, ...legacy } = fullPatch as any
      ;({ error } = await supabase.from("tickets").update(legacy).eq("id", ticket.id))
    }
    if (error) {
      setBusy(false)
      toast.error(/check constraint/i.test(error.message) ? "Apply the latest database migration to use this status." : "Couldn't update the ticket.")
      return
    }
    onChanged(patch)
    if (opts?.message && notify) {
      const sent = await notifyCustomer(opts.message)
      if (sent.ok) toast.success(`${opts.success} · customer notified`)
      else toast.warning(`${opts.success}, but the customer wasn't messaged: ${sent.error}`)
    } else if (opts) toast.success(opts.success)
    setBusy(false)
  }

  const resolve = () => update(
    { status: "resolved", resolution_notes: resolution.trim() || null, resolved_at: new Date().toISOString() },
    {
      success: "Ticket resolved",
      message: resolution.trim()
        ? `Hello! Your support ticket ${ticketNo(ticket.id)} has been resolved: ${resolution.trim()}. Reply here if you need anything else. 🙏`
        : `Hello! Your support ticket ${ticketNo(ticket.id)} has been resolved. Reply here if you need anything else. 🙏`,
    },
  )

  return (
    <Sheet open={!!ticket} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto p-0 sm:max-w-[500px]">
        <SheetHeader className="border-b border-slate-100 px-6 py-5">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[12px] font-bold text-slate-400">{ticketNo(ticket.id)}</span>
            <span className={cn("ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset", STATUS[status].cls)}>{STATUS[status].label}</span>
          </div>
          <SheetTitle className="text-[18px] font-black text-slate-900">{ticket.title}</SheetTitle>
          <SheetDescription className="text-[12px]">Opened {formatDateTime(ticket.created_at)}</SheetDescription>
        </SheetHeader>

        <div className="space-y-5 px-6 py-5">
          {ticket.description && <p className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-[13px] leading-relaxed text-slate-700">{ticket.description}</p>}

          <div className="grid grid-cols-2 gap-3">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Priority
              <select value={asPriority(ticket.priority)} disabled={busy} onChange={(e) => update({ priority: e.target.value }, { success: "Priority updated" })}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] font-semibold normal-case tracking-normal text-slate-700 outline-none focus:ring-2 focus:ring-indigo-100">
                {(Object.keys(PRIORITY) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY[p].label}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Status
              <select value={status} disabled={busy}
                onChange={(e) => {
                  const s = e.target.value as TicketStatus
                  if (s === "resolved") return resolve()
                  update({ status: s, ...(s === "open" || s === "in_progress" ? { resolved_at: null } : {}) }, {
                    success: `Marked "${STATUS[s].label}"`,
                    message: s === "waiting_customer" ? `Hi! About your ticket ${ticketNo(ticket.id)}: we need a little more information from you to continue. Please reply here when you can.` : undefined,
                  })
                }}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] font-semibold normal-case tracking-normal text-slate-700 outline-none focus:ring-2 focus:ring-indigo-100">
                {(Object.keys(STATUS) as TicketStatus[]).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
              </select>
            </label>
          </div>

          <div className="rounded-xl border border-slate-100 p-4">
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Customer</h3>
            <p className="text-[14px] font-semibold text-slate-900">{ticket.contact?.name || "Customer"}</p>
            {ticket.contact?.phone && <p className="text-[12px] text-slate-500">{formatPhone(ticket.contact.phone)}</p>}
            {conversationId ? (
              <a href={`/dashboard/inbox?c=${conversationId}`} className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-indigo-600 hover:underline"><MessageSquare className="h-3.5 w-3.5" /> Open chat</a>
            ) : <p className="mt-2 text-[11px] text-slate-400">No chat linked, so the customer can't be messaged from here.</p>}
          </div>

          {ticket.order && (
            <a href="/dashboard/orders" className="block rounded-xl border border-slate-100 p-4 transition hover:border-indigo-200">
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400"><ShoppingBag className="h-3.5 w-3.5" /> Linked order</h3>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[13px] font-semibold text-slate-800">#{shortOrderId(ticket.order.id)}</span>
                <span className="text-[13px] font-bold text-slate-900">{formatMoney(ticket.order.amount)}</span>
              </div>
              <p className="mt-1 text-[12px] text-slate-500">{STATUS_META[normalizeOrderStatus(ticket.order.status)].label}
                {Array.isArray(ticket.order.items) && ticket.order.items.length ? ` · ${ticket.order.items.map((i: any) => i.name).join(", ")}` : ""}</p>
            </a>
          )}

          {!isDone ? (
            <div className="space-y-3 rounded-2xl border border-slate-200 p-4">
              <h3 className="text-[13px] font-bold text-slate-900">Resolve ticket</h3>
              <textarea value={resolution} onChange={(e) => setResolution(e.target.value)} rows={3} maxLength={500}
                placeholder="What did you do to fix it? (shared with the customer)"
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[13px] outline-none focus:border-emerald-300 focus:ring-2 focus:ring-emerald-50" />
              <div className="flex flex-wrap gap-1.5">
                {RESOLUTION_PRESETS.map((p) => (
                  <button key={p} onClick={() => setResolution(p)} className="rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50">{p}</button>
                ))}
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-slate-600">
                <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} disabled={!conversationId} className="h-4 w-4 accent-emerald-600" />
                Message the customer on WhatsApp
              </label>
              <div className="flex gap-2">
                {status === "open" && (
                  <button onClick={() => update({ status: "in_progress" }, { success: "Marked in progress" })} disabled={busy}
                    className="flex-1 rounded-xl border border-slate-200 py-2.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Start working</button>
                )}
                <button onClick={resolve} disabled={busy}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-[13px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><CheckCircle2 className="h-4 w-4" /> Resolve</>}
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4">
              <p className="flex items-center gap-1.5 text-[13px] font-bold text-emerald-800"><CheckCircle2 className="h-4 w-4" /> {STATUS[status].label}{ticket.resolved_at ? ` · ${formatDateTime(ticket.resolved_at)}` : ""}</p>
              {ticket.resolution_notes && <p className="mt-1.5 text-[13px] text-emerald-900">{ticket.resolution_notes}</p>}
              <div className="mt-3 flex gap-2">
                {status === "resolved" && <button onClick={() => update({ status: "closed" }, { success: "Ticket closed" })} disabled={busy} className="rounded-lg bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Close</button>}
                <button onClick={() => update({ status: "open", resolved_at: null }, { success: "Ticket reopened" })} disabled={busy} className="rounded-lg bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Reopen</button>
              </div>
            </div>
          )}

          {asPriority(ticket.priority) === "urgent" && !isDone && (
            <p className="flex items-center gap-1.5 text-[12px] font-semibold text-rose-600"><AlertTriangle className="h-3.5 w-3.5" /> Urgent: aim to reply within the hour.</p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
