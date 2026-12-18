"use client"

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import {
  AlertTriangle, ArrowRight, BarChart3, CalendarClock, Check, Crown, Download, Eye, Loader2, MessageSquare,
  Minus, Percent, QrCode, Receipt, ShieldCheck, Sparkles, Sprout, Users, Wallet, Zap, type LucideIcon,
} from "lucide-react"
import { toast } from "sonner"
import { useMerchant } from "@/lib/merchant-context"
import { createClient } from "@/lib/supabase/client"
import { cn, formatNPR, formatDate, formatDateTime } from "@/lib/utils"
import { Bone, PageHeaderSkeleton, StatCardsSkeleton } from "@/components/dashboard/skeletons"
import { MIN_ONLINE_PAYMENT_NPR, feePct, formatPct } from "@/lib/fees"
import { btn } from "@/components/dashboard/kit"

const PERIODS = [
  { months: 1, label: "Monthly", discount: 0 },
  { months: 3, label: "3 months", discount: 0.05 },
  { months: 6, label: "6 months", discount: 0.1 },
  { months: 12, label: "Yearly", discount: 0.15 },
] as const

const PLAN_BLURB: Record<string, string> = {
  starter: "Start free with one channel and a small catalog.",
  plus: "For growing businesses that want full automation.",
  pro: "For high-volume sellers and multi-branch businesses.",
}
const PLAN_ICON: Record<string, LucideIcon> = { starter: Sprout, plus: Sparkles, pro: Crown }

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "usage", label: "Usage" },
  { id: "plans", label: "Plans" },
  { id: "receipts", label: "Receipts" },
] as const
type Tab = (typeof TABS)[number]["id"]

const unlimited = (n: number | null | undefined) => n === -1
const limitText = (n: number | null | undefined) => (unlimited(n) ? "Unlimited" : (n ?? 0).toLocaleString())
const ofLimit = (used: number, limit: number | null | undefined) => (unlimited(limit) ? used.toLocaleString() : `${used.toLocaleString()} of ${limitText(limit)}`)
const usedPct = (used: number, limit: number | null | undefined) => (unlimited(limit) || !limit ? 0 : Math.min(100, (used / limit) * 100))

type FeeRow = { id: string; fee_npr: number; order_amount: number; fee_pct: number; provider: string; charged_at: string; order: { customer_name: string | null } | null }

// ── Building blocks ────────────────────────────────────────────────────────────

function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn("overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]", className)}>{children}</section>
}

function PanelHead({ title, right, icon: Icon }: { title: string; right?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
      <h2 className="flex items-center gap-2 text-[14px] font-bold text-slate-900">{Icon && <Icon className="h-4 w-4 text-slate-400" />}{title}</h2>
      {right && <div className="text-[12px] text-slate-500">{right}</div>}
    </div>
  )
}

function Cell({ label, value, sub, icon: Icon }: { label: string; value: ReactNode; sub?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="px-5 py-4">
      <p className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500">{Icon && <Icon className="h-3.5 w-3.5 text-slate-400" />}{label}</p>
      <p className="mt-1 text-[17px] font-bold tracking-tight text-slate-900">{value}</p>
      {sub && <p className="mt-0.5 text-[12px] text-slate-400">{sub}</p>}
    </div>
  )
}

function StatCard({ label, value, sub, icon: Icon, tone = "slate" }: { label: string; value: ReactNode; sub?: ReactNode; icon: LucideIcon; tone?: "slate" | "indigo" }) {
  return (
    <div className={cn("rounded-2xl border p-4", tone === "indigo" ? "border-indigo-100 bg-indigo-50/60" : "border-slate-200/80 bg-white")}>
      <p className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500"><Icon className={cn("h-3.5 w-3.5", tone === "indigo" ? "text-indigo-500" : "text-slate-400")} />{label}</p>
      <p className="mt-1.5 text-[22px] font-black tracking-tight text-slate-900">{value}</p>
      {sub && <p className="mt-0.5 text-[12px] text-slate-500">{sub}</p>}
    </div>
  )
}

function Meter({ label, used, limit, unit: units, note }: { label: string; used: number; limit: number | null | undefined; unit: string; note?: string }) {
  const unit = units
  // "1 seat · unlimited", but "1 of 500 orders".
  const one = used === 1 ? units.replace(/ies$/, "y").replace(/s$/, "") : units
  const isUnlimited = unlimited(limit)
  const pct = usedPct(used, limit)
  return (
    <div className="px-5 py-4">
      <p className="text-[12px] font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-[13px] text-slate-500">
        <span className="text-[17px] font-bold text-slate-900">{used.toLocaleString()}</span>{" "}
        {isUnlimited ? `${one} · unlimited` : `of ${limitText(limit)} ${unit}`}
      </p>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className={cn("h-full rounded-full transition-all duration-700", isUnlimited ? "bg-emerald-400/50" : pct >= 90 ? "bg-rose-500" : pct >= 70 ? "bg-amber-400" : "bg-[#6366F1]")}
          style={{ width: isUnlimited ? "100%" : `${Math.max(pct, used > 0 ? 2 : 0)}%` }} />
      </div>
      {!isUnlimited && pct >= 90 ? <p className="mt-2 text-[12px] font-semibold text-rose-600">Almost at your limit. Upgrade for more.</p>
        : note ? <p className="mt-2 text-[12px] text-slate-400">{note}</p> : null}
    </div>
  )
}

function Badge({ tone, children }: { tone: "green" | "slate" | "amber" | "indigo"; children: ReactNode }) {
  const tones = { green: "bg-emerald-50 text-emerald-700 ring-emerald-200/70", slate: "bg-slate-100 text-slate-500 ring-slate-200/70", amber: "bg-amber-50 text-amber-700 ring-amber-200/70", indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200/70" }
  return <span className={cn("inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset", tones[tone])}>{children}</span>
}

function Empty({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <div className="flex items-center gap-3 px-5 py-6">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50"><Icon className="h-4.5 w-4.5 text-slate-400" /></div>
      <div><p className="text-[13px] font-semibold text-slate-800">{title}</p><p className="text-[12px] text-slate-500">{body}</p></div>
    </div>
  )
}

const btnGhost = btn.secondary
const btnPrimary = btn.primary

// ── Page ───────────────────────────────────────────────────────────────────────

export default function BillingPage() {
  const { merchant, tier, role, refreshMerchant } = useMerchant()
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const [tab, setTabState] = useState<Tab>("overview")
  const [tiers, setTiers] = useState<any[]>([])
  const [usage, setUsage] = useState<{ products: number; channels: number; team: number } | null>(null)
  const [history, setHistory] = useState<any[] | null>(null)
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(PERIODS[0])
  const [starting, setStarting] = useState<string | null>(null)
  const [feeRows, setFeeRows] = useState<FeeRow[] | null>(null) // null = fees not switched on

  const setTab = (t: Tab) => {
    setTabState(t)
    const url = new URL(window.location.href)
    if (t === "overview") url.searchParams.delete("tab"); else url.searchParams.set("tab", t)
    window.history.replaceState(null, "", url.pathname + url.search)
  }

  const load = useCallback(async () => {
    if (!merchant) return
    const [t, p, i, tm, h, f] = await Promise.all([
      supabase.from("subscription_tiers").select("*").order("price_npr"),
      supabase.from("products").select("id", { count: "exact", head: true }).eq("merchant_id", merchant.id),
      supabase.from("integrations").select("id", { count: "exact", head: true }).eq("merchant_id", merchant.id),
      supabase.from("team_members").select("id", { count: "exact", head: true }).eq("merchant_id", merchant.id).eq("status", "active"),
      supabase.from("subscription_payments").select("*, tier:subscription_tiers(display_name)")
        .eq("merchant_id", merchant.id).order("created_at", { ascending: false }).limit(50),
      // Unbilled payment fees (dynamic QR). An error means fees aren't switched on yet.
      supabase.from("platform_fees").select("id, fee_npr, order_amount, fee_pct, provider, charged_at, order:orders(customer_name)")
        .eq("merchant_id", merchant.id).is("payment_id", null).order("charged_at", { ascending: false }).limit(5000),
    ])
    setTiers(t.data || [])
    setUsage({ products: p.count || 0, channels: i.count || 0, team: (tm.count || 0) + 1 })
    setHistory(h.error ? [] : h.data || [])
    setFeeRows(f.error ? null : ((f.data || []) as unknown as FeeRow[]))
  }, [merchant, supabase])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    // Read once from the URL (avoids a Suspense boundary for useSearchParams).
    const params = new URLSearchParams(window.location.search)
    const t = params.get("tab")
    if (t && TABS.some((x) => x.id === t)) setTabState(t as Tab)
    // Back from Khalti: the server has already confirmed the payment with Khalti before redirecting.
    const result = params.get("payment")
    if (!result) return
    if (result === "paid") { toast.success("Payment received. Thank you! A receipt has been emailed to you."); refreshMerchant(); setTabState("receipts") }
    else if (result === "pending") toast.message("Khalti hasn't confirmed the payment yet. It will show here once it does.")
    else if (result === "expired") toast.error("The Khalti payment link expired. Please start again.")
    else toast.error("The payment didn't go through. You haven't been charged; please try again.")
    router.replace(result === "paid" ? "/dashboard/billing?tab=receipts" : "/dashboard/billing")
  }, [router, refreshMerchant])
  // Keep usage live while the page is open (AI replies are counted as they happen).
  useEffect(() => {
    const id = setInterval(() => refreshMerchant(), 30_000)
    return () => clearInterval(id)
  }, [refreshMerchant])

  const fees = useMemo(() => feeRows && {
    amount: Math.round(feeRows.reduce((s, r) => s + Number(r.fee_npr || 0), 0) * 100) / 100,
    volume: feeRows.reduce((s, r) => s + Number(r.order_amount || 0), 0),
    count: feeRows.length,
  }, [feeRows])

  const startCheckout = async (t: any | null) => {
    setStarting(t ? t.id : "fees")
    try {
      const body = t ? { kind: "plan", tierId: t.id, months: period.months } : { kind: "fees" }
      const res = await fetch("/api/billing/khalti", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const data = await res.json()
      if (!res.ok) { toast.error(data.error || "Couldn't start the payment."); return }
      if (data.paymentUrl) { window.location.href = data.paymentUrl; return }
      toast.error("Couldn't open Khalti. Please try again.")
    } catch {
      toast.error("Network error. Please try again.")
    } finally {
      setStarting(null)
    }
  }

  if (!merchant || !tier || !usage) {
    return <div className="mx-auto max-w-6xl space-y-6"><PageHeaderSkeleton /><Bone className="h-9 w-80 rounded-xl" /><Bone className="h-56 w-full rounded-2xl" /><StatCardsSkeleton count={2} /></div>
  }

  const periodEnd = merchant.current_period_end ? new Date(merchant.current_period_end) : null
  const lapsed = !!periodEnd && periodEnd.getTime() < Date.now()
  const effectiveTier = lapsed ? tiers.find((t) => t.name === "starter") || tier : tier
  const daysLeft = periodEnd ? Math.ceil((periodEnd.getTime() - Date.now()) / 86_400_000) : null
  const isPaidPlan = Number(tier.price_npr) > 0
  const canBuy = role === "admin" || role === "sub_admin"
  const rate = feePct(effectiveTier)
  const now = new Date()
  const resetsOn = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const canPayFees = !!fees && fees.amount >= MIN_ONLINE_PAYMENT_NPR && canBuy
  const PlanIcon = PLAN_ICON[tier.name] || Sprout
  const paidCount = (history || []).filter((h) => h.status === "paid").length

  const payFeesButton = (cls = btnPrimary) => (
    <button onClick={() => startCheckout(null)} disabled={!!starting} className={cls}>
      {starting === "fees" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />} Pay {formatNPR(fees?.amount || 0)} with Khalti
    </button>
  )

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-black tracking-tight text-slate-900">Billing</h1>
          <p className="mt-1 text-[14px] text-slate-500">Your plan, what you've used this month, payment fees and receipts.</p>
        </div>
        <div className="flex gap-2">
          {tab !== "plans" && <button onClick={() => setTab("plans")} className={btnGhost}>Compare plans</button>}
          {canPayFees ? payFeesButton() : canBuy && (lapsed || tier.name !== "pro") && (
            <button onClick={() => setTab("plans")} className={btnPrimary}><Zap className="h-4 w-4" /> {lapsed ? "Renew plan" : "Upgrade"}</button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="scrollbar-none flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_#e2e8f0]">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={cn("shrink-0 border-b-2 px-3.5 py-2.5 text-[13px] font-semibold transition",
              tab === t.id ? "border-[#6366F1] text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800")}>
            {t.label}
            {t.id === "receipts" && paidCount > 0 && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-[11px] text-slate-500">{paidCount}</span>}
          </button>
        ))}
      </div>

      {lapsed && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1"><p className="font-bold">Your {tier.display_name} plan ended on {formatDate(periodEnd)}.</p>
            <p className="mt-0.5">You're on Free plan limits and a {formatPct(rate)} payment fee until you renew. Your data is safe.</p></div>
          {canBuy && <button onClick={() => setTab("plans")} className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-[12px] font-bold text-white hover:bg-amber-600">Renew</button>}
        </div>
      )}

      {/* ── Overview ── */}
      {tab === "overview" && (
        <div className="space-y-6">
          <Panel>
            <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-[#6366F1] ring-1 ring-inset ring-indigo-100"><PlanIcon className="h-5 w-5" /></div>
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[17px] font-bold text-slate-900">{tier.display_name}</p>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[12px] font-semibold text-slate-600">{isPaidPlan ? `${formatNPR(tier.price_npr)} a month` : `${formatNPR(0)} a month`}</span>
                  {lapsed ? <Badge tone="amber">Ended</Badge> : <Badge tone="green">Active</Badge>}
                </div>
                <p className="mt-0.5 text-[13px] text-slate-500">{PLAN_BLURB[tier.name] || "Your current Torcia plan."}</p>
              </div>
              {canBuy && <button onClick={() => setTab("plans")} className={btnGhost}>Change plan</button>}
            </div>
            <div className="grid border-t border-slate-100 sm:grid-cols-2 lg:grid-cols-4 [&>*]:border-slate-100 sm:[&>*:nth-child(odd)]:border-r lg:[&>*]:border-r lg:[&>*:last-child]:border-r-0 max-lg:[&>*:nth-child(-n+2)]:border-b">
              <Cell icon={CalendarClock} label={isPaidPlan ? (lapsed ? "Ended on" : "Active until") : "Renewal"}
                value={isPaidPlan && periodEnd ? formatDate(periodEnd) : "Never expires"}
                sub={isPaidPlan && periodEnd && !lapsed && daysLeft !== null ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left · renews when you pay` : "Free plan, no card needed"} />
              <Cell icon={Percent} label="Payment fee" value={formatPct(rate)} sub="Of each dynamic QR payment" />
              <Cell icon={Users} label="Team seats" value={ofLimit(usage.team, effectiveTier?.max_team_members)} sub={unlimited(effectiveTier?.max_team_members) ? "Including you · unlimited" : "Including you"} />
              <Cell icon={Zap} label="Channels" value={ofLimit(usage.channels, effectiveTier?.max_channels)} sub={unlimited(effectiveTier?.max_channels) ? "Connected · unlimited" : "WhatsApp, Messenger, Instagram, email"} />
            </div>
            <div className="divide-y divide-slate-100 border-t border-slate-100">
              <div className="flex items-start gap-3 px-5 py-3.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50"><Eye className="h-4 w-4 text-slate-400" /></div>
                <div>
                  <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-800">Vision AI {effectiveTier?.vision_ai_enabled ? <Badge tone="green">Included</Badge> : <Badge tone="slate">Not on this plan</Badge>}</p>
                  <p className="text-[12px] text-slate-500">Torcia AI reads product photos and payment screenshots that customers send.</p>
                </div>
              </div>
              <div className="flex items-start gap-3 px-5 py-3.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50"><ShieldCheck className="h-4 w-4 text-slate-400" /></div>
                <div>
                  <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-800">Pay with Khalti <Badge tone="indigo">No auto-debit</Badge></p>
                  <p className="text-[12px] text-slate-500">You renew when you choose. Unpaid payment fees are added to your next plan payment.</p>
                </div>
              </div>
            </div>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Due this cycle */}
            <Panel className="flex flex-col">
              <PanelHead icon={Wallet} title="Payment fees this cycle" right={fees ? `${formatPct(rate)} per payment` : undefined} />
              {fees ? (
                <div className="flex flex-1 flex-col p-5">
                  <p className="text-[12px] font-medium text-slate-500">Unbilled so far</p>
                  <p className="mt-1 text-[30px] font-black tracking-tight text-slate-900">{formatNPR(fees.amount)}</p>
                  <dl className="mt-4 space-y-2 text-[13px]">
                    <div className="flex justify-between"><dt className="text-slate-500">Dynamic QR payments</dt><dd className="font-semibold text-slate-800">{fees.count.toLocaleString()}</dd></div>
                    <div className="flex justify-between"><dt className="text-slate-500">Collected from customers</dt><dd className="font-semibold text-slate-800">{formatNPR(fees.volume)}</dd></div>
                    <div className="flex justify-between"><dt className="text-slate-500">Billed</dt><dd className="font-semibold text-slate-800">End of the month, with your plan</dd></div>
                  </dl>
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
                    {canPayFees ? payFeesButton() : <p className="text-[12px] text-slate-400">{fees.amount > 0 ? `Under ${formatNPR(MIN_ONLINE_PAYMENT_NPR)}, so it rolls into your next bill.` : "Nothing due right now."}</p>}
                    <button onClick={() => setTab("usage")} className="ml-auto inline-flex items-center gap-1 text-[12px] font-semibold text-[#6366F1] hover:text-indigo-700">See each payment <ArrowRight className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
              ) : <Empty icon={Wallet} title="No payment fees" body="Fees start once dynamic QR payments are switched on for your store." />}
            </Panel>

            {/* This month */}
            <Panel className="flex flex-col">
              <PanelHead icon={BarChart3} title="This month" right={`Resets ${formatDate(resetsOn)}`} />
              <div className="flex-1 divide-y divide-slate-100">
                <Meter label="AI replies" used={merchant.ai_replies_used || 0} limit={effectiveTier?.max_ai_replies} unit="replies" />
                <Meter label="Automated orders (QR)" used={merchant.auto_orders_used || 0} limit={effectiveTier?.max_auto_orders} unit="orders" />
              </div>
              <div className="border-t border-slate-100 px-5 py-3">
                <button onClick={() => setTab("usage")} className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#6366F1] hover:text-indigo-700">Full usage <ArrowRight className="h-3.5 w-3.5" /></button>
              </div>
            </Panel>
          </div>

          <Panel>
            <PanelHead icon={Receipt} title="Recent payments" right={(history?.length || 0) > 0 ? <button onClick={() => setTab("receipts")} className="font-semibold text-[#6366F1] hover:text-indigo-700">View all</button> : undefined} />
            <ReceiptsTable rows={history === null ? null : history.slice(0, 3)} compact />
          </Panel>
        </div>
      )}

      {/* ── Usage ── */}
      {tab === "usage" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard icon={MessageSquare} label="AI replies" value={(merchant.ai_replies_used || 0).toLocaleString()} sub={unlimited(effectiveTier?.max_ai_replies) ? "Unlimited on your plan" : `of ${limitText(effectiveTier?.max_ai_replies)} this month`} />
            <StatCard icon={QrCode} label="Automated orders" value={(merchant.auto_orders_used || 0).toLocaleString()} sub={unlimited(effectiveTier?.max_auto_orders) ? "Unlimited on your plan" : `of ${limitText(effectiveTier?.max_auto_orders)} this month`} />
            <StatCard icon={Wallet} label="Collected via dynamic QR" value={formatNPR(fees?.volume || 0)} sub={`${(fees?.count || 0).toLocaleString()} payment${fees?.count === 1 ? "" : "s"} since your last bill`} />
            <StatCard icon={Percent} tone="indigo" label="Fees due" value={formatNPR(fees?.amount || 0)} sub={`At ${formatPct(rate)} · billed end of month`} />
          </div>

          <Panel>
            <PanelHead title="Included every month" right={`Resets on ${formatDate(resetsOn)} · never rolls over`} />
            <div className="grid divide-y divide-slate-100 md:grid-cols-2 md:divide-x md:divide-y-0">
              <Meter label="AI replies" used={merchant.ai_replies_used || 0} limit={effectiveTier?.max_ai_replies} unit="replies" note="Every message Torcia AI sends for you counts as one reply." />
              <Meter label="Automated orders (QR)" used={merchant.auto_orders_used || 0} limit={effectiveTier?.max_auto_orders} unit="orders" note="Orders where Torcia AI sends the payment QR on its own." />
            </div>
          </Panel>

          <Panel>
            <PanelHead title="Plan limits" right="Stay the same each month" />
            <div className="grid divide-y divide-slate-100 md:grid-cols-3 md:divide-x md:divide-y-0">
              <Meter label="Products" used={usage.products} limit={effectiveTier?.max_products} unit="products" />
              <Meter label="Channels" used={usage.channels} limit={effectiveTier?.max_channels} unit="channels" />
              <Meter label="Team seats" used={usage.team} limit={effectiveTier?.max_team_members} unit="seats" />
            </div>
          </Panel>

          <Panel>
            <PanelHead icon={Wallet} title="Payment fees since your last bill" right={fees && fees.count > 50 ? `Latest 50 of ${fees.count}` : undefined} />
            {!feeRows || feeRows.length === 0 ? (
              <Empty icon={QrCode} title="No dynamic QR payments in this cycle" body="Static QR, cash and bank transfers have no Torcia fee." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-[13px]">
                  <thead><tr className="border-b border-slate-100 text-[12px] font-medium text-slate-500">
                    <th className="px-5 py-2.5 font-medium">Paid on</th><th className="px-5 py-2.5 font-medium">Customer</th><th className="px-5 py-2.5 font-medium">Via</th>
                    <th className="px-5 py-2.5 text-right font-medium">Payment</th><th className="px-5 py-2.5 text-right font-medium">Rate</th><th className="px-5 py-2.5 text-right font-medium">Fee</th></tr></thead>
                  <tbody className="divide-y divide-slate-50">
                    {feeRows.slice(0, 50).map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-2.5 text-slate-600">{formatDateTime(r.charged_at)}</td>
                        <td className="px-5 py-2.5 font-medium text-slate-800">{r.order?.customer_name || "Customer"}</td>
                        <td className="px-5 py-2.5 text-slate-500">{r.provider === "nepalpay" ? "NepalPay" : "Fonepay"}</td>
                        <td className="px-5 py-2.5 text-right text-slate-700">{formatNPR(r.order_amount)}</td>
                        <td className="px-5 py-2.5 text-right text-slate-500">{formatPct(Number(r.fee_pct))}</td>
                        <td className="px-5 py-2.5 text-right font-semibold text-slate-900">{formatNPR(r.fee_npr)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr className="border-t border-slate-100 bg-slate-50/60">
                    <td colSpan={3} className="px-5 py-2.5 text-[12px] font-semibold text-slate-600">Total ({fees!.count.toLocaleString()} payments)</td>
                    <td className="px-5 py-2.5 text-right font-semibold text-slate-700">{formatNPR(fees!.volume)}</td><td />
                    <td className="px-5 py-2.5 text-right font-bold text-slate-900">{formatNPR(fees!.amount)}</td>
                  </tr></tfoot>
                </table>
              </div>
            )}
          </Panel>
          <p className="text-[12px] text-slate-400">The fee is worked out when the bank confirms a payment, at your plan's rate on that day. Usage counts update every 30 seconds while this page is open.</p>
        </div>
      )}

      {/* ── Plans ── */}
      {tab === "plans" && (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[13px] text-slate-500">Pay with Khalti. No auto-debit. Unpaid payment fees are added to the total.</p>
            <div className="flex rounded-xl bg-slate-100 p-1">
              {PERIODS.map((p) => (
                <button key={p.months} onClick={() => setPeriod(p)}
                  className={cn("rounded-lg px-3 py-1.5 text-[12px] font-semibold transition", period.months === p.months ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>
                  {p.label}{p.discount > 0 && <span className="ml-1 text-emerald-600">−{p.discount * 100}%</span>}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {tiers.map((t) => {
              const current = t.id === tier.id && !lapsed
              const price = Number(t.price_npr)
              const total = Math.round(price * period.months * (1 - period.discount))
              const featured = t.name === "plus"
              const lower = price < Number(tier.price_npr) && !lapsed
              const Icon = PLAN_ICON[t.name] || Sprout
              return (
                <div key={t.id} className={cn("flex flex-col rounded-2xl border bg-white p-5", featured ? "border-indigo-300 ring-4 ring-indigo-50" : "border-slate-200/80")}>
                  <div className="flex items-center gap-2">
                    <Icon className={cn("h-4 w-4", featured ? "text-[#6366F1]" : t.name === "pro" ? "text-amber-500" : "text-slate-400")} />
                    <h3 className="text-[15px] font-bold text-slate-900">{t.display_name}</h3>
                    {current ? <Badge tone="indigo">Current plan</Badge> : featured ? <Badge tone="green">Most popular</Badge> : null}
                  </div>
                  <p className="mt-3"><span className="text-[28px] font-black tracking-tight text-slate-900">{formatNPR(price)}</span><span className="ml-1 text-[13px] text-slate-400">/month</span></p>
                  <p className="mt-0.5 h-4 text-[12px] text-slate-500">{price > 0 && period.months > 1 ? `${formatNPR(total)} for ${period.months} months` : price > 0 ? "Billed monthly" : "Free forever"}</p>
                  <p className="mt-2 text-[13px] font-semibold text-slate-800">{limitText(t.max_ai_replies)} AI replies · {formatPct(feePct(t))} payment fee</p>
                  <p className="mt-0.5 text-[12px] text-slate-500">{PLAN_BLURB[t.name] || ""}</p>
                  <div className="mt-5 flex-1" />
                  {current ? (
                    isPaidPlan ? (
                      <button onClick={() => startCheckout(t)} disabled={!canBuy || !!starting} className={cn(btnGhost, "w-full py-2.5")}>
                        {starting === t.id ? <Loader2 className="h-4 w-4 animate-spin" /> : `Renew · ${formatNPR(total)}`}
                      </button>
                    ) : <div className="rounded-xl bg-slate-100 py-2.5 text-center text-[13px] font-semibold text-slate-400">Current plan</div>
                  ) : price === 0 ? (
                    <div className="rounded-xl py-2.5 text-center text-[12px] text-slate-400">Your plan returns to Free if not renewed</div>
                  ) : (
                    <button onClick={() => startCheckout(t)} disabled={!canBuy || !!starting} className={cn(featured ? btnPrimary : btnGhost, "w-full py-2.5")}>
                      {starting === t.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <>{lower ? "Switch to" : "Upgrade to"} {t.display_name} · {formatNPR(total)}</>}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          {!canBuy && <p className="text-center text-[12px] text-slate-500">Only the store owner or an admin can change the plan.</p>}

          {/* Compare table */}
          {tiers.length > 0 && (
            <Panel>
              <PanelHead title="Compare every limit" />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-[13px]">
                  <thead><tr className="border-b border-slate-100">
                    <th className="px-5 py-3 text-left text-[12px] font-medium text-slate-500">Included</th>
                    {tiers.map((t) => <th key={t.id} className={cn("px-5 py-3 text-left text-[13px] font-bold", t.id === tier.id && !lapsed ? "text-[#6366F1]" : "text-slate-900")}>{t.display_name}</th>)}
                  </tr></thead>
                  <tbody className="divide-y divide-slate-50">
                    {([
                      ["Price", (t: any) => (Number(t.price_npr) > 0 ? `${formatNPR(t.price_npr)}/month` : "Free")],
                      ["Payment fee (dynamic QR)", (t: any) => formatPct(feePct(t))],
                      ["AI replies a month", (t: any) => limitText(t.max_ai_replies)],
                      ["Automated orders a month", (t: any) => limitText(t.max_auto_orders)],
                      ["Products", (t: any) => limitText(t.max_products)],
                      ["Channels", (t: any) => limitText(t.max_channels)],
                      ["Team seats", (t: any) => limitText(t.max_team_members)],
                      ["Vision AI", (t: any) => (t.vision_ai_enabled ? true : false)],
                    ] as [string, (t: any) => string | boolean][]).map(([label, get]) => (
                      <tr key={label}>
                        <td className="px-5 py-2.5 text-slate-500">{label}</td>
                        {tiers.map((t) => {
                          const v = get(t)
                          return <td key={t.id} className="px-5 py-2.5 font-medium text-slate-800">
                            {v === true ? <Check className="h-4 w-4 text-emerald-500" /> : v === false ? <Minus className="h-4 w-4 text-slate-300" /> : v}
                          </td>
                        })}
                      </tr>
                    ))}
                    {(() => {
                      // Extra plan features from the database (limits above are shown from the numbers).
                      const extra = (t: any) => (Array.isArray(t.features) ? t.features.filter((x: unknown) => typeof x === "string" && !/(AI replies|channel|auto (QR|orders)|vision ai|products|team|fee|everything in)/i.test(x)) : []) as string[]
                      const all = Array.from(new Set(tiers.flatMap(extra)))
                      return all.map((f) => (
                        <tr key={f}>
                          <td className="px-5 py-2.5 text-slate-500">{f}</td>
                          {tiers.map((t) => <td key={t.id} className="px-5 py-2.5">{extra(t).includes(f) ? <Check className="h-4 w-4 text-emerald-500" /> : <Minus className="h-4 w-4 text-slate-300" />}</td>)}
                        </tr>
                      ))
                    })()}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}
        </div>
      )}

      {/* ── Receipts ── */}
      {tab === "receipts" && (
        <Panel>
          <PanelHead icon={Receipt} title="Payments and receipts" right="Download an invoice for any paid payment" />
          <ReceiptsTable rows={history} />
        </Panel>
      )}
    </div>
  )
}

function ReceiptsTable({ rows, compact }: { rows: any[] | null; compact?: boolean }) {
  if (rows === null) return <div className="space-y-3 p-5"><Bone className="h-4 w-2/3" /><Bone className="h-4 w-1/2" /></div>
  if (rows.length === 0) return <Empty icon={Receipt} title="No payments yet" body="Plan and fee payments made with Khalti will show here with their invoices." />
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[600px] text-left text-[13px]">
        {!compact && (
          <thead><tr className="border-b border-slate-100 text-[12px] text-slate-500">
            <th className="px-5 py-2.5 font-medium">Date</th><th className="px-5 py-2.5 font-medium">For</th><th className="px-5 py-2.5 font-medium">Reference</th>
            <th className="px-5 py-2.5 text-right font-medium">Amount</th><th className="px-5 py-2.5 font-medium">Status</th><th className="px-5 py-2.5"><span className="sr-only">Invoice</span></th></tr></thead>
        )}
        <tbody className="divide-y divide-slate-50">
          {rows.map((h) => (
            <tr key={h.id} className="hover:bg-slate-50/60">
              <td className="px-5 py-3 text-slate-600">{formatDateTime(h.paid_at || h.created_at)}</td>
              <td className="px-5 py-3 font-semibold text-slate-800">
                {h.kind === "fees" ? "Payment fees" : `${h.tier?.display_name || "Plan"} · ${h.months} mo`}
                <span className="block text-[11px] font-normal text-slate-400">
                  {h.provider === "khalti" ? "Khalti" : "Fonepay"}{h.kind !== "fees" && Number(h.fee_amount_npr) > 0 ? ` · incl. ${formatNPR(h.fee_amount_npr)} payment fees` : ""}
                </span>
              </td>
              {!compact && <td className="px-5 py-3 font-mono text-[12px] text-slate-500">{h.reference}</td>}
              <td className="px-5 py-3 text-right font-semibold text-slate-900">{formatNPR(h.amount_npr)}</td>
              <td className="px-5 py-3">
                <Badge tone={h.status === "paid" ? "green" : h.status === "awaiting_payment" ? "amber" : "slate"}>
                  {h.status === "awaiting_payment" ? "Awaiting payment" : h.status[0].toUpperCase() + h.status.slice(1)}
                </Badge>
              </td>
              <td className="px-5 py-3 text-right">
                {h.status === "paid" && <a href={`/api/billing/invoice/${h.id}`} className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#6366F1] hover:text-indigo-700"><Download className="h-3.5 w-3.5" /> Invoice</a>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
