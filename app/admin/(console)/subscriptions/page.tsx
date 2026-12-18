"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import { BellRing, Loader2 } from "lucide-react"
import { adminFetch, Bone, dateFmt, daysUntil, npr, Pager, Panel, Pill } from "@/components/admin/ui"
import { useAdmin } from "@/components/admin/admin-shell"
import { can } from "@/lib/admin/permissions"
import { cn } from "@/lib/utils"

const STATUS_CLS: Record<string, string> = { paid: "bg-emerald-50 text-emerald-700", awaiting_payment: "bg-amber-50 text-amber-700", failed: "bg-rose-50 text-rose-700", expired: "bg-slate-100 text-slate-500" }

export default function SubscriptionsPage() {
  const admin = useAdmin()
  const [status, setStatus] = useState("")
  const [page, setPage] = useState(1)
  const [d, setD] = useState<any>(null)
  const [running, setRunning] = useState(false)

  useEffect(() => {
    setD(null)
    adminFetch(`/api/admin/subscriptions?status=${status}&page=${page}`).then(({ ok, data }) => ok && setD(data))
  }, [status, page])

  const runReminders = async () => {
    setRunning(true)
    const { ok, data } = await adminFetch("/api/admin/notifications", { method: "POST", json: { action: "run_plan_expiry" } })
    setRunning(false)
    if (!ok) return toast.error(data.error || "Couldn't run reminders.")
    toast.success(`Checked ${data.checked} plans: ${data.reminders} reminder(s) and ${data.expired} expiry notice(s) sent.`)
  }

  const List = ({ rows, empty, lapsed }: { rows: any[]; empty: string; lapsed?: boolean }) => rows.length === 0 ? <p className="p-5 text-[13px] text-slate-500">{empty}</p> : (
    <ul className="divide-y divide-slate-50">
      {rows.map((m) => {
        const t = Array.isArray(m.tier) ? m.tier[0] : m.tier
        const left = daysUntil(m.current_period_end)
        return (
          <li key={m.id}><Link href={`/admin/merchants/${m.id}?tab=subscription`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
            <span className="min-w-0"><span className="block truncate text-[13px] font-semibold text-slate-800">{m.business_name}</span><span className="text-[11px] text-slate-500">{t?.display_name} · {dateFmt(m.current_period_end)}</span></span>
            <span className={cn("shrink-0 text-[12px] font-bold", lapsed ? "text-rose-600" : left !== null && left <= 3 ? "text-rose-600" : "text-amber-600")}>{lapsed ? `${Math.abs(left || 0)}d ago` : `${left}d left`}</span>
          </Link></li>
        )
      })}
    </ul>
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-slate-900">Subscriptions</h1>
          <p className="text-[13px] text-slate-500">Plan payments (verified with Fonepay) and plans that need renewing. Reminders go out automatically 7, 3 and 1 day(s) before a plan ends.</p>
        </div>
        {can(admin?.role, "notifications.broadcast") && (
          <button onClick={runReminders} disabled={running} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />} Send due reminders now
          </button>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Ending in the next 14 days">{d ? <List rows={d.expiring} empty="No plans end soon." /> : <div className="p-5"><Bone className="h-32" /></div>}</Panel>
        <Panel title="Lapsed (not renewed)">{d ? <List rows={d.lapsed} empty="No lapsed plans." lapsed /> : <div className="p-5"><Bone className="h-32" /></div>}</Panel>
      </div>

      <Panel title="Plan payments" action={
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px]">
          <option value="">All</option><option value="paid">Paid</option><option value="awaiting_payment">Awaiting payment</option><option value="failed">Failed</option><option value="expired">Expired</option>
        </select>}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead><tr className="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <th className="px-5 py-3">Reference</th><th className="px-5 py-3">Merchant</th><th className="px-5 py-3">Plan</th><th className="px-5 py-3">Amount</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">Bank txn</th><th className="px-5 py-3">Date</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-50">
              {!d ? <tr><td colSpan={7} className="p-5"><Bone className="h-40" /></td></tr> : d.payments.length === 0 ? <tr><td colSpan={7} className="px-5 py-10 text-center text-slate-500">No payments.</td></tr> : d.payments.map((p: any) => (
                <tr key={p.id}>
                  <td className="px-5 py-2.5 font-mono text-slate-500">{p.reference}</td>
                  <td className="px-5 py-2.5"><Link href={`/admin/merchants/${p.merchant?.id}`} className="font-semibold text-slate-800 hover:text-indigo-600">{p.merchant?.business_name}</Link></td>
                  <td className="px-5 py-2.5">{p.tier?.display_name} · {p.months} mo</td>
                  <td className="px-5 py-2.5 font-semibold">{npr(p.paid_amount_npr ?? p.amount_npr)}</td>
                  <td className="px-5 py-2.5"><Pill className={STATUS_CLS[p.status]}>{p.status.replace("_", " ")}</Pill></td>
                  <td className="px-5 py-2.5 font-mono text-slate-500">{p.bank_txn_id || "—"}</td>
                  <td className="px-5 py-2.5 text-slate-500">{dateFmt(p.paid_at || p.created_at, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {d && <Pager page={d.page} total={d.total} pageSize={30} onPage={setPage} />}
      </Panel>
    </div>
  )
}
