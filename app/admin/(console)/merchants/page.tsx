"use client"

import { Suspense, useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Search, Ban } from "lucide-react"
import { adminFetch, Bone, dateFmt, daysUntil, KycPill, Pager, Panel, Pill } from "@/components/admin/ui"

export default function MerchantsPage() {
  return <Suspense fallback={null}><Merchants /></Suspense>
}

function Merchants() {
  const router = useRouter()
  const sp = useSearchParams()
  const [q, setQ] = useState(sp.get("q") || "")
  const [res, setRes] = useState<{ rows: any[]; total: number; page: number; pageSize: number } | null>(null)
  const filters = { kyc: sp.get("kyc") || "", plan: sp.get("plan") || "", status: sp.get("status") || "", page: Number(sp.get("page")) || 1, q: sp.get("q") || "" }

  const setParam = useCallback((patch: Record<string, string | number>) => {
    const next = new URLSearchParams(sp.toString())
    for (const [k, v] of Object.entries(patch)) (v === "" || v === 1 && k === "page") ? next.delete(k) : next.set(k, String(v))
    if (!("page" in patch)) next.delete("page")
    router.replace(`/admin/merchants?${next.toString()}`)
  }, [router, sp])

  useEffect(() => {
    setRes(null)
    const p = new URLSearchParams({ ...filters, page: String(filters.page) } as any)
    adminFetch(`/api/admin/merchants?${p}`).then(({ ok, data }) => ok && setRes(data as any))
  }, [sp.toString()]) // eslint-disable-line react-hooks/exhaustive-deps

  // Debounced search
  useEffect(() => {
    const t = setTimeout(() => { if (q !== filters.q) setParam({ q }) }, 350)
    return () => clearTimeout(t)
  }, [q]) // eslint-disable-line react-hooks/exhaustive-deps

  const select = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] font-medium text-slate-700 focus:outline-none"

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-bold tracking-tight text-slate-900">Merchants</h1>
        <p className="text-[13px] text-slate-500">Every store on Torcia, their verification, plan and status.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[260px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or phone" aria-label="Search merchants"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-[13px] focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-50" />
        </div>
        <select value={filters.kyc} onChange={(e) => setParam({ kyc: e.target.value })} className={select} aria-label="KYC status">
          <option value="">All KYC</option><option value="pending">Pending review</option><option value="approved">Verified</option>
          <option value="not_submitted">Not submitted</option><option value="resubmit">Changes requested</option><option value="rejected">Rejected</option>
        </select>
        <select value={filters.plan} onChange={(e) => setParam({ plan: e.target.value })} className={select} aria-label="Plan">
          <option value="">All plans</option><option value="starter">Starter</option><option value="plus">Plus</option><option value="pro">Pro</option>
        </select>
        <select value={filters.status} onChange={(e) => setParam({ status: e.target.value })} className={select} aria-label="Status">
          <option value="">Any status</option><option value="active">Active</option><option value="suspended">Suspended</option>
          <option value="expiring">Plan ending in 7 days</option><option value="lapsed">Plan lapsed</option>
        </select>
      </div>

      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <th className="px-5 py-3">Merchant</th><th className="px-5 py-3">KYC</th><th className="px-5 py-3">Plan</th>
                <th className="px-5 py-3">Renews / ends</th><th className="px-5 py-3">AI replies</th><th className="px-5 py-3">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {!res ? Array.from({ length: 8 }).map((_, i) => (
                <tr key={i}><td colSpan={6} className="px-5 py-3"><Bone className="h-9 w-full" /></td></tr>
              )) : res.rows.length === 0 ? (
                <tr><td colSpan={6} className="px-5 py-14 text-center text-[13px] text-slate-500">No merchants match these filters.</td></tr>
              ) : res.rows.map((m) => {
                const t = Array.isArray(m.tier) ? m.tier[0] : m.tier
                const left = daysUntil(m.current_period_end)
                return (
                  <tr key={m.id} className="cursor-pointer transition hover:bg-slate-50" onClick={() => router.push(`/admin/merchants/${m.id}`)}>
                    <td className="px-5 py-3">
                      <Link href={`/admin/merchants/${m.id}`} onClick={(e) => e.stopPropagation()} className="block">
                        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-900">{m.business_name}{m.suspended_at && <Pill className="bg-rose-100 text-rose-700"><Ban className="h-3 w-3" /> Suspended</Pill>}</span>
                        <span className="text-[12px] text-slate-500">{m.email || m.phone || "—"}</span>
                      </Link>
                    </td>
                    <td className="px-5 py-3"><KycPill status={m.kyc_status} /></td>
                    <td className="px-5 py-3 text-[13px] font-medium text-slate-700">{t?.display_name}</td>
                    <td className="px-5 py-3 text-[12px]">
                      {m.current_period_end ? (
                        <span className={left !== null && left < 0 ? "font-semibold text-rose-600" : left !== null && left <= 7 ? "font-semibold text-amber-600" : "text-slate-600"}>
                          {dateFmt(m.current_period_end)}{left !== null && (left < 0 ? " · lapsed" : ` · ${left}d`)}
                        </span>
                      ) : <span className="text-slate-400">Free plan</span>}
                    </td>
                    <td className="px-5 py-3 text-[12px] text-slate-600">{Number(m.ai_replies_used || 0).toLocaleString()}</td>
                    <td className="px-5 py-3 text-[12px] text-slate-500">{dateFmt(m.created_at)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {res && <Pager page={res.page} total={res.total} pageSize={res.pageSize} onPage={(p) => setParam({ page: p })} />}
      </Panel>
    </div>
  )
}
