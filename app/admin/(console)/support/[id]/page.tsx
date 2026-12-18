"use client"

import { use, useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft, ExternalLink } from "lucide-react"
import { toast } from "sonner"
import { adminFetch, Bone, KycPill, Panel, inputCls } from "@/components/admin/ui"
import { SupportThread, type SupportMessage } from "@/components/support/thread"
import { SUPPORT_CATEGORIES, type SupportCategory, type SupportStatus } from "@/lib/support"

type Ticket = {
  id: string; subject: string; category: SupportCategory; status: SupportStatus; priority: string; created_at: string
  merchant: { id: string; business_name: string; email: string; kyc_status: string; suspended_at: string | null } | null
}

export default function AdminTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [data, setData] = useState<{ ticket: Ticket; messages: SupportMessage[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { ok, data } = await adminFetch(`/api/admin/support/${id}`)
    if (!ok) return setError(data.error || "Couldn't load the ticket.")
    setData(data as any)
  }, [id])
  useEffect(() => { load() }, [load])

  const update = async (payload: { body?: string; status?: SupportStatus; priority?: string }) => {
    const { ok, data: d } = await adminFetch(`/api/admin/support/${id}`, { method: "POST", json: payload })
    if (!ok) { toast.error(d.error || "Couldn't save."); return false }
    if (payload.body) toast.success("Reply sent. The merchant was notified by email.")
    await load()
    return true
  }

  if (error) return <p className="mx-auto max-w-5xl rounded-2xl bg-rose-50 p-5 text-[13px] text-rose-700">{error}</p>
  if (!data) return <div className="mx-auto max-w-5xl space-y-3"><Bone className="h-8 w-64" /><Bone className="h-96" /></div>
  const t = data.ticket

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Link href="/admin/support" className="inline-flex items-center gap-1 text-[12px] font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Support queue</Link>
      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <Panel className="flex h-[640px] flex-col overflow-hidden" title={t.subject}>
          <SupportThread messages={data.messages} side="torcia" onReply={(body) => update({ body })} placeholder="Reply to the merchant (they get it in-app and by email)…" />
        </Panel>
        <div className="space-y-4">
          <Panel title="Merchant">
            <div className="space-y-2 p-5 text-[13px]">
              <p className="font-semibold text-slate-900">{t.merchant?.business_name}</p>
              <p className="text-slate-500">{t.merchant?.email}</p>
              <div className="flex items-center gap-2">{t.merchant && <KycPill status={t.merchant.kyc_status} />}{t.merchant?.suspended_at && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-600">Suspended</span>}</div>
              {t.merchant && <Link href={`/admin/merchants/${t.merchant.id}`} className="inline-flex items-center gap-1 text-[12px] font-semibold text-indigo-600">Open merchant <ExternalLink className="h-3.5 w-3.5" /></Link>}
            </div>
          </Panel>
          <Panel title="Ticket">
            <div className="space-y-3 p-5 text-[13px]">
              <p className="text-slate-500">{SUPPORT_CATEGORIES[t.category]} · opened {new Date(t.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</p>
              <label className="block"><span className="mb-1 block text-[12px] font-semibold text-slate-700">Status</span>
                <select value={t.status} onChange={(e) => update({ status: e.target.value as SupportStatus })} className={inputCls}>
                  <option value="open">Needs reply (waiting on Torcia)</option>
                  <option value="waiting_on_merchant">Waiting on merchant</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </select></label>
              <label className="block"><span className="mb-1 block text-[12px] font-semibold text-slate-700">Priority</span>
                <select value={t.priority} onChange={(e) => update({ priority: e.target.value })} className={inputCls}>
                  {["low", "normal", "high", "urgent"].map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
                </select></label>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  )
}
