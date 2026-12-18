"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight, ShieldCheck } from "lucide-react"
import { adminFetch, Bone, dateFmt, KycPill, Panel } from "@/components/admin/ui"
import { cn } from "@/lib/utils"

const VIEWS = [
  { key: "pending", label: "Waiting for review" },
  { key: "resubmit", label: "Changes requested" },
  { key: "rejected", label: "Rejected" },
  { key: "not_submitted", label: "Not submitted" },
  { key: "approved", label: "Verified" },
]

export default function KycQueuePage() {
  const [view, setView] = useState("pending")
  const [rows, setRows] = useState<any[] | null>(null)

  useEffect(() => {
    setRows(null)
    adminFetch(`/api/admin/merchants?kyc=${view}`).then(({ ok, data }) => setRows(ok ? data.rows : []))
  }, [view])

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-bold tracking-tight text-slate-900">KYC queue</h1>
        <p className="text-[13px] text-slate-500">Verification unlocks automatic Fonepay/NepalPay QR. Until then, merchants take payment with their own static QR.</p>
      </div>
      <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200/70 bg-white p-1">
        {VIEWS.map((v) => (
          <button key={v.key} onClick={() => setView(v.key)} className={cn("rounded-lg px-3.5 py-2 text-[13px] font-semibold", view === v.key ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-50")}>{v.label}</button>
        ))}
      </div>
      <Panel>
        {!rows ? <div className="space-y-2 p-5">{Array.from({ length: 5 }).map((_, i) => <Bone key={i} className="h-12" />)}</div>
          : rows.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center"><ShieldCheck className="mb-3 h-10 w-10 text-slate-200" /><p className="text-[13px] text-slate-500">Nothing here.</p></div>
          ) : (
            <ul className="divide-y divide-slate-50">
              {rows.map((m) => (
                <li key={m.id}>
                  <Link href={`/admin/merchants/${m.id}?tab=kyc`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-slate-50">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-[12px] font-bold text-slate-600">{m.business_name?.slice(0, 2).toUpperCase()}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold text-slate-800">{m.business_name}</span><span className="text-[12px] text-slate-500">{m.email || "—"} · joined {dateFmt(m.created_at)}</span></span>
                    <KycPill status={m.kyc_status} />
                    <ArrowRight className="h-4 w-4 text-slate-300" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
      </Panel>
    </div>
  )
}
