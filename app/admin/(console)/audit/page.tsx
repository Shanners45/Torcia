"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { adminFetch, Bone, dateFmt, inputCls, Pager, Panel, Pill } from "@/components/admin/ui"

const ACTOR: Record<string, string> = { admin: "bg-slate-900 text-white", user: "bg-indigo-50 text-indigo-700", system: "bg-slate-100 text-slate-600", webhook: "bg-amber-50 text-amber-700", ai: "bg-violet-50 text-violet-700" }

export default function AuditPage() {
  const [action, setAction] = useState("")
  const [page, setPage] = useState(1)
  const [d, setD] = useState<any>(null)

  useEffect(() => {
    setD(null)
    const t = setTimeout(() => adminFetch(`/api/admin/audit?action=${encodeURIComponent(action)}&page=${page}`).then(({ ok, data }) => ok && setD(data)), 250)
    return () => clearTimeout(t)
  }, [action, page])

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-bold tracking-tight text-slate-900">Audit log</h1>
        <p className="text-[13px] text-slate-500">Every sensitive action by merchants, staff and the system. Read-only.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <input value={action} onChange={(e) => { setAction(e.target.value); setPage(1) }} placeholder="Filter by action (e.g. admin. or payment.)" className={`${inputCls} max-w-sm`} />
        {["admin.", "kyc.", "payment.", "subscription.", "team.", "channel."].map((p) => (
          <button key={p} onClick={() => { setAction(p); setPage(1) }} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-50">{p}</button>
        ))}
      </div>
      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead><tr className="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <th className="px-5 py-3">When</th><th className="px-5 py-3">Action</th><th className="px-5 py-3">By</th><th className="px-5 py-3">Merchant</th><th className="px-5 py-3">Details</th><th className="px-5 py-3">IP</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-50">
              {!d ? <tr><td colSpan={6} className="p-5"><Bone className="h-64" /></td></tr> : d.rows.length === 0 ? <tr><td colSpan={6} className="px-5 py-10 text-center text-slate-500">No entries.</td></tr> : d.rows.map((r: any) => (
                <tr key={r.id} className="align-top">
                  <td className="whitespace-nowrap px-5 py-2.5 text-slate-500">{dateFmt(r.created_at, true)}</td>
                  <td className="px-5 py-2.5 font-mono font-semibold text-slate-800">{r.action}</td>
                  <td className="px-5 py-2.5"><Pill className={ACTOR[r.actor_type] || ACTOR.system}>{r.details?.admin || r.actor_type}</Pill></td>
                  <td className="px-5 py-2.5">{r.merchant ? <Link href={`/admin/merchants/${r.merchant.id}`} className="font-semibold text-slate-700 hover:text-indigo-600">{r.merchant.business_name}</Link> : "—"}</td>
                  <td className="max-w-[380px] px-5 py-2.5"><code className="line-clamp-2 break-all text-[11px] text-slate-500">{JSON.stringify(r.details)}</code></td>
                  <td className="px-5 py-2.5 font-mono text-slate-400">{r.ip || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {d && <Pager page={d.page} total={d.total} pageSize={50} onPage={setPage} />}
      </Panel>
    </div>
  )
}
