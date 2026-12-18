"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Store, ShieldCheck, Wallet, TrendingUp, AlertTriangle, CalendarClock, ShoppingBag, Bot, ArrowRight } from "lucide-react"
import { adminFetch, Bone, dateFmt, daysUntil, npr, Panel, StatCard } from "@/components/admin/ui"
import { useAdmin } from "@/components/admin/admin-shell"

export default function AdminOverview() {
  const admin = useAdmin()
  const [d, setD] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    adminFetch("/api/admin/overview").then(({ ok, data }) => (ok ? setD(data) : setErr(data.error || "Couldn't load the overview.")))
  }, [])

  if (err) return <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-[13px] text-rose-700">{err}</div>
  if (!d) return (
    <div className="space-y-6">
      <Bone className="h-8 w-64" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Bone key={i} className="h-28 rounded-2xl" />)}</div>
      <div className="grid gap-4 lg:grid-cols-3"><Bone className="h-72 rounded-2xl lg:col-span-2" /><Bone className="h-72 rounded-2xl" /></div>
    </div>
  )

  const s = d.stats
  const maxSignup = Math.max(1, ...d.signups.map((x: any) => x.count))
  const hour = Number(new Date().toLocaleString("en-US", { timeZone: "Asia/Kathmandu", hour: "numeric", hour12: false }))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-bold tracking-tight text-slate-900">Good {hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}, {admin?.name?.split(" ")[0]}</h1>
        <p className="text-[13px] text-slate-500">Platform health across every Torcia merchant.</p>
      </div>

      {s.kyc_pending > 0 && (
        <Link href="/admin/kyc" className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3.5 text-[13px] font-semibold text-amber-800 hover:bg-amber-100">
          <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> {s.kyc_pending} merchant{s.kyc_pending > 1 ? "s are" : " is"} waiting for KYC review. They can't take payments until you decide.</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      )}

      <div className="stagger grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Merchants" value={s.merchants_total.toLocaleString()} hint={`+${s.merchants_new_7d} in 7 days`} icon={Store} tone="indigo" />
        <StatCard label="Verified" value={s.kyc_approved.toLocaleString()} hint={`${s.kyc_pending} pending review`} icon={ShieldCheck} tone="emerald" />
        <StatCard label="MRR" value={npr(s.mrr_npr)} hint={`${s.paid_active} active paid plans`} icon={Wallet} tone="indigo" />
        <StatCard label="Revenue (30d)" value={npr(s.revenue_30d_npr)} hint="Verified Fonepay payments" icon={TrendingUp} tone="emerald" />
        <StatCard label="Ending in 7 days" value={s.expiring_7d} hint="Reminders sent automatically" icon={CalendarClock} tone="amber" />
        <StatCard label="Lapsed paid plans" value={s.lapsed} hint="On Starter limits now" icon={AlertTriangle} tone="rose" />
        <StatCard label="Merchant GMV (30d)" value={npr(s.gmv_30d_npr)} hint={`${s.orders_30d.toLocaleString()} orders`} icon={ShoppingBag} />
        <StatCard label="AI replies (month)" value={Number(s.ai_replies_month).toLocaleString()} hint={`${s.suspended} suspended merchants`} icon={Bot} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="New merchants · last 30 days" className="lg:col-span-2">
          <div className="flex h-48 items-end gap-1 px-5 pb-4 pt-6">
            {d.signups.map((x: any) => (
              <div key={x.date} className="group relative flex-1">
                <div className="w-full rounded-t bg-indigo-500/80 transition group-hover:bg-indigo-600" style={{ height: `${Math.max(3, (x.count / maxSignup) * 160)}px` }} />
                <span className="pointer-events-none absolute -top-7 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-white group-hover:block">{x.date.slice(5)}: {x.count}</span>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Plans">
          <ul className="space-y-3 p-5">
            {(s.tiers || []).map((t: any) => (
              <li key={t.name}>
                <div className="mb-1 flex justify-between text-[13px]"><span className="font-semibold text-slate-700">{t.name}</span><span className="text-slate-500">{t.count}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${s.merchants_total ? (t.count / s.merchants_total) * 100 : 0}%` }} /></div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="KYC queue" action={<Link href="/admin/kyc" className="text-[12px] font-bold text-indigo-600">View all</Link>}>
          {d.kycQueue.length === 0 ? <p className="p-5 text-[13px] text-slate-500">Nothing to review. 🎉</p> : (
            <ul className="divide-y divide-slate-50">
              {d.kycQueue.map((k: any) => (
                <li key={k.merchant_id}><Link href={`/admin/merchants/${k.merchant_id}?tab=kyc`} className="flex items-center justify-between px-5 py-3 hover:bg-slate-50">
                  <span className="min-w-0"><span className="block truncate text-[13px] font-semibold text-slate-800">{k.legal_name || k.merchant?.business_name}</span><span className="text-[11px] text-slate-500">Submitted {dateFmt(k.submitted_at, true)}</span></span>
                  <ArrowRight className="h-4 w-4 text-slate-300" />
                </Link></li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Plans ending soon" action={<Link href="/admin/subscriptions" className="text-[12px] font-bold text-indigo-600">View all</Link>}>
          {d.expiring.length === 0 ? <p className="p-5 text-[13px] text-slate-500">No plans end in the next 14 days.</p> : (
            <ul className="divide-y divide-slate-50">
              {d.expiring.map((m: any) => {
                const t = Array.isArray(m.tier) ? m.tier[0] : m.tier
                const left = daysUntil(m.current_period_end)
                return (
                  <li key={m.id}><Link href={`/admin/merchants/${m.id}`} className="flex items-center justify-between px-5 py-3 hover:bg-slate-50">
                    <span className="min-w-0"><span className="block truncate text-[13px] font-semibold text-slate-800">{m.business_name}</span><span className="text-[11px] text-slate-500">{t?.display_name} · {dateFmt(m.current_period_end)}</span></span>
                    <span className={`text-[12px] font-bold ${left !== null && left <= 3 ? "text-rose-600" : "text-amber-600"}`}>{left}d</span>
                  </Link></li>
                )
              })}
            </ul>
          )}
        </Panel>
        <Panel title="Recent plan payments">
          {d.payments.length === 0 ? <p className="p-5 text-[13px] text-slate-500">No payments yet.</p> : (
            <ul className="divide-y divide-slate-50">
              {d.payments.map((p: any) => (
                <li key={p.id} className="flex items-center justify-between px-5 py-3">
                  <span className="min-w-0"><span className="block truncate text-[13px] font-semibold text-slate-800">{p.merchant?.business_name}</span><span className="text-[11px] text-slate-500">{p.tier?.display_name} · {p.months} mo · {dateFmt(p.paid_at)}</span></span>
                  <span className="text-[13px] font-bold text-emerald-600">{npr(p.amount_npr)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  )
}
