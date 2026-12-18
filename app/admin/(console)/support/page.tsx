"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { LifeBuoy } from "lucide-react"
import { adminFetch, Bone, Pager, Panel } from "@/components/admin/ui"
import { cn, timeAgo } from "@/lib/utils"
import { SUPPORT_CATEGORIES, SUPPORT_STATUS, type SupportCategory, type SupportStatus } from "@/lib/support"

type Row = { id: string; subject: string; category: SupportCategory; status: SupportStatus; priority: string; last_author: string; last_message_at: string; merchant: { business_name: string } | null }
const FILTERS = [
  { id: "active", label: "Active" },
  { id: "open", label: "Waiting on Torcia" },
  { id: "waiting_on_merchant", label: "Waiting on merchant" },
  { id: "resolved", label: "Resolved" },
  { id: "closed", label: "Closed" },
]
// Staff see the status from Torcia's side.
const STAFF_LABEL: Record<SupportStatus, string> = { open: "Needs reply", waiting_on_merchant: "Waiting on merchant", resolved: "Resolved", closed: "Closed" }

export default function AdminSupportPage() {
  const [filter, setFilter] = useState("active")
  const [page, setPage] = useState(1)
  const [data, setData] = useState<{ tickets: Row[]; total: number; pageSize: number; waitingOnTorcia: number; notReady?: string } | null>(null)

  useEffect(() => {
    setData(null)
    adminFetch(`/api/admin/support?status=${filter}&page=${page - 1}`).then(({ data }) => setData(data as any))
  }, [filter, page])

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-[24px] font-bold tracking-tight text-slate-900">Support</h1>
        <p className="text-[13px] text-slate-500">Requests merchants send from Help & Support. Replies reach them in the dashboard and by email.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f.id} onClick={() => { setFilter(f.id); setPage(1) }}
            className={cn("rounded-full px-3.5 py-1.5 text-[12px] font-bold", filter === f.id ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50")}>
            {f.label}{f.id === "open" && data?.waitingOnTorcia ? ` (${data.waitingOnTorcia})` : ""}
          </button>
        ))}
      </div>
      <Panel>
        {!data ? (
          <div className="space-y-2 p-5">{[0, 1, 2, 3].map((i) => <Bone key={i} className="h-12" />)}</div>
        ) : data.notReady ? (
          <p className="p-6 text-[13px] text-amber-700">The support tables aren't in the database yet (migration 20261210120000).</p>
        ) : data.tickets.length === 0 ? (
          <div className="flex flex-col items-center p-10 text-center"><LifeBuoy className="mb-2 h-9 w-9 text-slate-200" /><p className="text-[13px] text-slate-500">Nothing here.</p></div>
        ) : (
          <>
            <ul className="divide-y divide-slate-100">
              {data.tickets.map((t) => (
                <li key={t.id}>
                  <Link href={`/admin/support/${t.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {t.priority === "urgent" || t.priority === "high" ? <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-rose-600">{t.priority}</span> : null}
                        <span className="truncate text-[13px] font-semibold text-slate-900">{t.subject}</span>
                      </div>
                      <p className="truncate text-[12px] text-slate-500">{t.merchant?.business_name || "Unknown store"} · {SUPPORT_CATEGORIES[t.category]}</p>
                    </div>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold", t.status === "open" ? "bg-rose-50 text-rose-600" : SUPPORT_STATUS[t.status].cls)}>{STAFF_LABEL[t.status]}</span>
                    <span className="w-16 shrink-0 text-right text-[11px] text-slate-400">{timeAgo(t.last_message_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
          </>
        )}
      </Panel>
    </div>
  )
}
