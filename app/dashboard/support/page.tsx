"use client"

import { Suspense, useCallback, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { LifeBuoy, Loader2, Plus, CheckCircle2, RotateCcw, ArrowLeft } from "lucide-react"
import { toast } from "sonner"
import { cn, timeAgo } from "@/lib/utils"
import { SUPPORT_CATEGORIES, SUPPORT_STATUS, type SupportCategory, type SupportStatus } from "@/lib/support"
import { SupportThread, type SupportMessage } from "@/components/support/thread"

type Ticket = { id: string; subject: string; category: SupportCategory; status: SupportStatus; last_author: string; last_message_at: string; created_at: string }
const field = "w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[13px] text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"

function SupportInner() {
  const params = useSearchParams()
  const [tickets, setTickets] = useState<Ticket[] | null>(null)
  const [notReady, setNotReady] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(params.get("t"))
  const [creating, setCreating] = useState(false)
  const [thread, setThread] = useState<{ ticket: Ticket; messages: SupportMessage[] } | null>(null)
  const [form, setForm] = useState({ subject: "", category: "other" as SupportCategory, body: "" })
  const [busy, setBusy] = useState(false)

  const loadList = useCallback(async () => {
    const res = await fetch("/api/support", { cache: "no-store" })
    const d = await res.json().catch(() => ({}))
    setTickets(d.tickets || [])
    setNotReady(d.notReady || null)
  }, [])
  const loadThread = useCallback(async (id: string) => {
    const res = await fetch(`/api/support/${id}`, { cache: "no-store" })
    if (!res.ok) { setThread(null); return }
    setThread(await res.json())
  }, [])

  useEffect(() => { loadList() }, [loadList])
  useEffect(() => { if (selected) loadThread(selected); else setThread(null) }, [selected, loadThread])

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const res = await fetch("/api/support", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) })
    const d = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return toast.error(d.error || "Couldn't send. Try again.")
    toast.success("Sent. Torcia support usually replies within one working day.")
    setForm({ subject: "", category: "other", body: "" })
    setCreating(false)
    await loadList()
    setSelected(d.id)
  }

  const update = async (payload: { body?: string; status?: SupportStatus }) => {
    if (!selected) return false
    const res = await fetch(`/api/support/${selected}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) { toast.error(d.error || "Couldn't send."); return false }
    await Promise.all([loadThread(selected), loadList()])
    return true
  }

  if (!tickets) return <div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-slate-300" /></div>

  const showDetail = creating || !!selected
  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-slate-900">Help & Support</h1>
          <p className="mt-1 text-[14px] text-slate-500">Questions about billing, payments, channels or anything else? Write to the Torcia team here.</p>
        </div>
        {!notReady && <button onClick={() => { setCreating(true); setSelected(null) }} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-[13px] font-bold text-white hover:bg-slate-800"><Plus className="h-4 w-4" /> New request</button>}
      </div>

      {notReady && <p className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-[13px] text-amber-800">{notReady}</p>}

      <div className="grid min-h-[520px] gap-4 lg:grid-cols-[320px_1fr]">
        <div className={cn("overflow-hidden rounded-2xl border border-slate-200 bg-white", showDetail && "hidden lg:block")}>
          {tickets.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center">
              <LifeBuoy className="mb-3 h-10 w-10 text-slate-200" />
              <p className="text-[14px] font-semibold text-slate-700">No requests yet</p>
              <p className="mt-1 text-[13px] text-slate-400">When you write to Torcia, your conversations appear here.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {tickets.map((t) => (
                <li key={t.id}>
                  <button onClick={() => { setSelected(t.id); setCreating(false) }} className={cn("w-full px-4 py-3.5 text-left hover:bg-slate-50", selected === t.id && "bg-slate-50")}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-semibold text-slate-900">{t.subject}</span>
                      <span className="shrink-0 text-[11px] text-slate-400">{timeAgo(t.last_message_at)}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", SUPPORT_STATUS[t.status].cls)}>{SUPPORT_STATUS[t.status].label}</span>
                      <span className="truncate text-[11px] text-slate-400">{SUPPORT_CATEGORIES[t.category]}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={cn("flex min-h-[520px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white", !showDetail && "hidden lg:flex")}>
          {creating ? (
            <form onSubmit={create} className="space-y-4 p-6">
              <button type="button" onClick={() => setCreating(false)} className="inline-flex items-center gap-1 text-[12px] font-semibold text-slate-500 lg:hidden"><ArrowLeft className="h-4 w-4" /> Back</button>
              <h2 className="text-[17px] font-bold text-slate-900">New request</h2>
              <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Topic</span>
                <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as SupportCategory })} className={field}>
                  {Object.entries(SUPPORT_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select></label>
              <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Subject</span>
                <input required minLength={3} maxLength={160} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="e.g. Instagram messages aren't arriving" className={field} /></label>
              <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Details</span>
                <textarea required minLength={10} maxLength={5000} rows={7} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="What happened, when, and anything you've tried. Never share passwords." className={cn(field, "resize-none")} /></label>
              <button disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-[13px] font-bold text-white hover:bg-slate-800 disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />} Send to Torcia</button>
            </form>
          ) : thread ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div className="min-w-0">
                  <button onClick={() => setSelected(null)} className="mb-1 inline-flex items-center gap-1 text-[12px] font-semibold text-slate-500 lg:hidden"><ArrowLeft className="h-4 w-4" /> All requests</button>
                  <h2 className="truncate text-[15px] font-bold text-slate-900">{thread.ticket.subject}</h2>
                  <p className="text-[12px] text-slate-400">{SUPPORT_CATEGORIES[thread.ticket.category]} · <span className={cn("rounded-full px-1.5 py-0.5 font-bold", SUPPORT_STATUS[thread.ticket.status].cls)}>{SUPPORT_STATUS[thread.ticket.status].label}</span></p>
                </div>
                {thread.ticket.status === "resolved" || thread.ticket.status === "closed"
                  ? thread.ticket.status === "resolved" && <button onClick={() => update({ status: "open" })} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-[12px] font-bold text-slate-600 hover:bg-slate-200"><RotateCcw className="h-3.5 w-3.5" /> Reopen</button>
                  : <button onClick={() => update({ status: "resolved" })} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-[12px] font-bold text-emerald-700 hover:bg-emerald-100"><CheckCircle2 className="h-3.5 w-3.5" /> Mark resolved</button>}
              </div>
              <SupportThread messages={thread.messages} side="merchant" onReply={(body) => update({ body })}
                disabled={thread.ticket.status === "closed" ? "This request is closed. Open a new one if you need more help." : null} />
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-slate-400">
              <LifeBuoy className="mb-3 h-10 w-10 text-slate-200" />
              <p className="text-[13px]">Pick a request, or start a new one.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default function SupportPage() {
  return <Suspense fallback={null}><SupportInner /></Suspense>
}
