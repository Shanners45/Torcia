"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Megaphone, Plus, Loader2, Play, Users, CheckCircle2, RefreshCw, Send, Trash2, X, AlertTriangle } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { PageHeaderSkeleton, ListSkeleton } from "@/components/dashboard/skeletons"
import { Pager, PAGE_SIZE, pageRange, safeSearch } from "@/components/dashboard/pager"
import { Badge, EmptyState, PageHeader, Panel, PanelHead, SearchInput, Segmented, Toolbar, btn, table, type Tone } from "@/components/dashboard/kit"
import { cn, timeAgo } from "@/lib/utils"

const AUDIENCES = [
  { key: "all", label: "All WhatsApp customers" },
  { key: "last_30_days", label: "Active in the last 30 days" },
  { key: "past_buyers", label: "Past buyers" },
  { key: "abandoned_cart", label: "Didn't finish paying" },
] as const

const STATUS: Record<string, { label: string; cls: string; hint: string; tone: Tone }> = {
  draft: { label: "Draft", cls: "bg-slate-100 text-slate-600", hint: "Submit it to Meta for approval.", tone: "slate" },
  pending_approval: { label: "Waiting for Meta", cls: "bg-amber-50 text-amber-700", hint: "Meta usually reviews templates within minutes to a few hours.", tone: "amber" },
  approved: { label: "Approved", cls: "bg-emerald-50 text-emerald-700", hint: "Ready to send.", tone: "green" },
  rejected: { label: "Rejected", cls: "bg-rose-50 text-rose-600", hint: "Edit the wording and create a new campaign.", tone: "rose" },
  sending: { label: "Sending…", cls: "bg-indigo-50 text-indigo-600", hint: "Messages are going out now.", tone: "indigo" },
  sent: { label: "Sent", cls: "bg-indigo-50 text-indigo-700", hint: "", tone: "violet" },
}

const STATUS_FILTERS = [
  { value: "all", label: "All campaigns", statuses: null },
  { value: "draft", label: "Drafts", statuses: ["draft"] },
  { value: "review", label: "With Meta", statuses: ["pending_approval", "rejected"] },
  { value: "ready", label: "Ready to send", statuses: ["approved"] },
  { value: "sent", label: "Sent", statuses: ["sending", "sent"] },
] as const
type StatusFilter = (typeof STATUS_FILTERS)[number]["value"]

export default function BroadcastPage() {
  const supabase = useMemo(() => createClient(), [])
  const { merchant, role } = useMerchant()
  const [campaigns, setCampaigns] = useState<any[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmSend, setConfirmSend] = useState<{ campaign: any; count: number | null } | null>(null)
  const [draft, setDraft] = useState({ name: "", message_template: "", audience_type: "all" })
  const [audienceCount, setAudienceCount] = useState<number | null>(null)
  const [connected, setConnected] = useState<boolean | null>(null)

  const [search, setSearch] = useState("")
  const [q, setQ] = useState("")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
  useEffect(() => { const t = setTimeout(() => { setQ(search); setPage(1) }, 300); return () => clearTimeout(t) }, [search])
  useEffect(() => { setPage(1) }, [statusFilter])

  const fetchData = useCallback(async () => {
    if (!merchant) return
    const [from, to] = pageRange(page)
    let query = supabase.from("broadcast_campaigns").select("*", { count: "exact" }).eq("merchant_id", merchant.id)
    const term = safeSearch(q)
    if (term) query = query.or(`name.ilike.%${term}%,message_template.ilike.%${term}%`)
    const st = STATUS_FILTERS.find((f) => f.value === statusFilter)?.statuses
    if (st) query = query.in("status", st)
    const { data, count, error } = await query.order("created_at", { ascending: false }).range(from, to)
    if (error) toast.error("Couldn't load campaigns.")
    setCampaigns(data || [])
    setTotal(count || 0)
    setLoading(false)
  }, [merchant, supabase, page, q, statusFilter])

  useEffect(() => {
    if (!merchant) return
    fetchData()
    supabase.from("integrations").select("platform, is_active").eq("merchant_id", merchant.id).eq("platform", "whatsapp").maybeSingle()
      .then(({ data }) => setConnected(!!data && data.is_active !== false))
  }, [merchant, fetchData, supabase])

  // While something is sending, refresh every few seconds.
  useEffect(() => {
    if (!campaigns.some((c) => c.status === "sending")) return
    const t = setInterval(fetchData, 4000)
    return () => clearInterval(t)
  }, [campaigns, fetchData])

  const countAudience = useCallback(async (type: string) => {
    const res = await fetch(`/api/broadcasts/audience?type=${type}`)
    const data = await res.json().catch(() => ({}))
    return res.ok ? (data.count as number) : null
  }, [])

  useEffect(() => {
    if (!showModal) return
    setAudienceCount(null)
    countAudience(draft.audience_type).then(setAudienceCount)
  }, [showModal, draft.audience_type, countAudience])

  const canRun = role === "admin"

  const create = async () => {
    if (!merchant) return
    const name = draft.name.trim()
    const body = draft.message_template.trim()
    if (name.length < 3) return toast.error("Give the campaign a name (at least 3 characters).")
    if (body.length < 10) return toast.error("Write a message of at least 10 characters.")
    setSaving(true)
    const { error } = await supabase.from("broadcast_campaigns").insert({
      merchant_id: merchant.id, name: name.slice(0, 80), message_template: body.slice(0, 1024), audience_filter: { type: draft.audience_type },
    })
    setSaving(false)
    if (error) return toast.error(error.message.includes("security") || error.message.includes("permission") ? "Only admins can create broadcasts." : "Couldn't save the campaign.")
    setShowModal(false)
    setDraft({ name: "", message_template: "", audience_type: "all" })
    toast.success("Draft saved. Submit it to Meta for approval next.")
    fetchData()
  }

  const run = async (c: any, action: "submit" | "refresh" | "send") => {
    setBusy(`${c.id}:${action}`)
    try {
      const res = await fetch(`/api/broadcasts/${c.id}/${action}`, { method: "POST" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(data.error || "Something went wrong."); return }
      if (action === "submit") toast.success(data.status === "approved" ? "Approved by Meta. You can send it now." : "Submitted. Meta is reviewing your message.")
      if (action === "refresh") toast[data.status === "rejected" ? "error" : "success"](
        data.status === "approved" ? "Approved! Ready to send." : data.status === "rejected" ? `Rejected by Meta${data.reason ? `: ${data.reason}` : "."}` : "Still waiting for Meta's review.")
      if (action === "send") toast.success(`Sending to ${data.recipients} customer${data.recipients === 1 ? "" : "s"}…`)
      fetchData()
    } catch {
      toast.error("Network error. Try again.")
    } finally {
      setBusy(null)
    }
  }

  const remove = async (c: any) => {
    const { error } = await supabase.from("broadcast_campaigns").delete().eq("id", c.id)
    if (error) return toast.error("Couldn't delete this campaign.")
    setCampaigns((list) => list.filter((x) => x.id !== c.id))
    toast.success("Draft deleted.")
  }

  const openSend = async (c: any) => {
    setConfirmSend({ campaign: c, count: null })
    const count = await countAudience(c.audience_filter?.type || "all")
    setConfirmSend((s) => (s ? { ...s, count } : s))
  }

  if (loading || !merchant) return <div className="mx-auto max-w-6xl space-y-6"><PageHeaderSkeleton /><ListSkeleton rows={5} withImage={false} /></div>

  const preview = draft.message_template.replace(/\{\{1\}\}/g, "Sita")
  const inputCls = "w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-[13px] focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"

  const filtered = !!q || statusFilter !== "all"
  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-12">
      <PageHeader title="Broadcasts" description="Send approved WhatsApp campaigns to groups of customers."
        actions={canRun && <button onClick={() => setShowModal(true)} className={btn.primary}><Plus className="h-4 w-4" /> New campaign</button>} />

      {connected === false && (
        <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0" /> Connect your WhatsApp Business number in Channels before submitting campaigns.
        </div>
      )}

      <Panel>
        <div className="grid divide-y divide-slate-100 md:grid-cols-3 md:divide-x md:divide-y-0">
          {[
            { n: 1, t: "Write your message", d: "Use {{1}} for the customer's name." },
            { n: 2, t: "Submit to Meta", d: "Meta reviews it, usually within minutes." },
            { n: 3, t: "Send", d: "Customers tagged opted_out are always skipped." },
          ].map((x) => (
            <div key={x.n} className="flex items-start gap-3 px-5 py-4">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[12px] font-bold text-[#6366F1] ring-1 ring-inset ring-indigo-100">{x.n}</span>
              <div><p className="text-[13px] font-semibold text-slate-900">{x.t}</p><p className="text-[12px] text-slate-500">{x.d}</p></div>
            </div>
          ))}
        </div>
      </Panel>

      <Toolbar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search campaign name or message" />
        <Segmented value={statusFilter} onChange={setStatusFilter} options={STATUS_FILTERS.map((f) => ({ value: f.value, label: f.label }))} />
      </Toolbar>

      <Panel>
        <PanelHead icon={Megaphone} title={`${total.toLocaleString()} campaign${total === 1 ? "" : "s"}`} right={filtered ? "Filtered" : undefined} />
        {campaigns.length === 0 ? (
          <EmptyState icon={Megaphone} title={filtered ? "No campaigns match these filters" : "No campaigns yet"}
            body={filtered ? "Try a different search or status." : "Announce a sale, a new arrival or a festival offer."}
            action={canRun && !filtered ? <button onClick={() => setShowModal(true)} className={btn.primary}><Plus className="h-4 w-4" /> New campaign</button> : undefined} />
        ) : (
          <div className={table.wrap}>
            <table className={cn(table.table, "min-w-[760px]")}>
              <thead><tr className={table.headRow}>
                <th className={table.th}>Campaign</th><th className={table.th}>Status</th><th className={table.th}>Audience</th><th className={table.th}>Results</th>
                {canRun && <th className={cn(table.th, "text-right")}>Next step</th>}
              </tr></thead>
              <tbody className={table.body}>
                {campaigns.map((c) => {
                  const st = STATUS[c.status] || { label: c.status, cls: "", hint: "", tone: "slate" as Tone }
                  const aud = AUDIENCES.find((a) => a.key === (c.audience_filter?.type || "all"))
                  const b = (a: string) => busy === `${c.id}:${a}`
                  return (
                    <tr key={c.id} className={table.row}>
                      <td className={cn(table.td, "max-w-[320px]")}>
                        <p className="truncate font-semibold text-slate-900">{c.name}</p>
                        <p className="truncate text-[12px] text-slate-500">{c.message_template}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">Created {timeAgo(c.created_at)}</p>
                      </td>
                      <td className={table.td}>
                        <Badge dot tone={st.tone}>{c.status === "sending" && <Loader2 className="h-3 w-3 animate-spin" />}{st.label}</Badge>
                        {st.hint && <p className="mt-1 max-w-[180px] text-[11px] text-slate-400">{st.hint}</p>}
                      </td>
                      <td className={table.td}><span className="flex items-center gap-1.5 text-slate-600"><Users className="h-4 w-4 text-slate-400" /> {aud?.label || "All customers"}</span></td>
                      <td className={cn(table.td, "text-[12px] text-slate-600")}>
                        {c.status === "sent" || c.status === "sending" ? (
                          <span className="flex items-center gap-1"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> {c.delivered_count ?? 0} of {c.total_recipients ?? 0} sent</span>
                        ) : <span className="text-slate-300">—</span>}
                      </td>
                      {canRun && (
                        <td className={cn(table.td, "text-right")}>
                          <div className="flex items-center justify-end gap-1.5">
                            {(c.status === "draft" || c.status === "rejected") && (
                              <>
                                {c.status === "draft" && (
                                  <button onClick={() => run(c, "submit")} disabled={!!busy || connected === false} className={btn.secondary}>
                                    {b("submit") ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Submit to Meta
                                  </button>
                                )}
                                <button onClick={() => remove(c)} aria-label="Delete" title="Delete" className={cn(btn.icon, "hover:border-rose-300 hover:text-rose-500")}><Trash2 className="h-4 w-4" /></button>
                              </>
                            )}
                            {c.status === "pending_approval" && (
                              <button onClick={() => run(c, "refresh")} disabled={!!busy} className={btn.secondary}>
                                <RefreshCw className={cn("h-3.5 w-3.5", b("refresh") && "animate-spin")} /> Check status
                              </button>
                            )}
                            {c.status === "approved" && (
                              <button onClick={() => openSend(c)} disabled={!!busy} className={btn.primary}><Play className="h-3.5 w-3.5" /> Send now</button>
                            )}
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
        <Pager page={page} total={total} pageSize={PAGE_SIZE} onPage={setPage} />
      </Panel>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]" onClick={() => setShowModal(false)}>
          <div className="page-enter flex max-h-[90vh] w-full max-w-[600px] flex-col rounded-[24px] border border-slate-100 bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 p-6">
              <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Megaphone className="h-5 w-5 text-[#6366F1]" /> New campaign</h3>
              <button onClick={() => setShowModal(false)} aria-label="Close" className="rounded-xl p-2 text-slate-400 hover:bg-slate-50"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-5 overflow-y-auto p-6">
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Campaign name</span>
                <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={80} placeholder="e.g. Dashain sale" className={inputCls} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Send to</span>
                <select value={draft.audience_type} onChange={(e) => setDraft({ ...draft, audience_type: e.target.value })} className={inputCls}>
                  {AUDIENCES.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
                </select>
                <span className="mt-1 block text-[11px] text-slate-500">
                  {audienceCount === null ? "Counting customers…" : `${audienceCount} customer${audienceCount === 1 ? "" : "s"} right now (opted-out customers excluded)`}
                </span>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Message</span>
                <textarea value={draft.message_template} onChange={(e) => setDraft({ ...draft, message_template: e.target.value })} rows={5} maxLength={1024}
                  placeholder={"Namaste {{1}}! 🎉 Our Dashain sale is live: 20% off everything until Sunday. Reply to this message to order."} className={cn(inputCls, "resize-none")} />
                <span className="mt-1 flex justify-between text-[11px] text-slate-500">
                  <span>Use {"{{1}}"} for the customer's first name.</span><span>{draft.message_template.length}/1024</span>
                </span>
              </label>
              {draft.message_template.trim() && (
                <div className="rounded-2xl bg-[#E7FFDB] p-4">
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700">Preview</p>
                  <p className="whitespace-pre-wrap text-[13px] text-slate-800">{preview}</p>
                </div>
              )}
              <button onClick={create} disabled={saving}
                className="flex w-full justify-center rounded-xl bg-[#6366F1] py-3 text-[14px] font-bold text-white shadow-lg shadow-indigo-500/25 hover:bg-indigo-600 disabled:opacity-50">
                {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : "Save draft"}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmSend && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]" onClick={() => setConfirmSend(null)}>
          <div className="page-enter w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[16px] font-bold text-slate-900">Send "{confirmSend.campaign.name}"?</h3>
            <p className="mt-2 text-[13px] text-slate-500">
              {confirmSend.count === null ? "Counting recipients…" : `This sends a WhatsApp message to ${confirmSend.count} customer${confirmSend.count === 1 ? "" : "s"}. Meta charges per marketing message. This can't be undone.`}
            </p>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setConfirmSend(null)} className="flex-1 rounded-xl bg-slate-100 py-2.5 text-[13px] font-bold text-slate-600 hover:bg-slate-200">Cancel</button>
              <button disabled={!confirmSend.count} onClick={() => { const c = confirmSend.campaign; setConfirmSend(null); run(c, "send") }}
                className="flex-1 rounded-xl bg-emerald-500 py-2.5 text-[13px] font-bold text-white hover:bg-emerald-600 disabled:opacity-50">Send now</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
