"use client"

import { Suspense, useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { toast } from "sonner"
import { ArrowLeft, Ban, BellRing, CheckCircle2, ToggleLeft, FileText, Loader2, Mail, MessageSquare, Phone, RotateCcw, Send, ShieldCheck, XCircle, CreditCard, Gauge, Bell, History, Store } from "lucide-react"
import { adminFetch, Bone, dateFmt, daysUntil, Dialog, inputCls, KycPill, npr, Panel, Pill, StepUpDialog } from "@/components/admin/ui"
import { useAdmin } from "@/components/admin/admin-shell"
import { can } from "@/lib/admin/permissions"
import { cn } from "@/lib/utils"
import { FEATURES, FEATURE_LABEL, type Feature } from "@/lib/features"

const TABS = [
  { key: "overview", label: "Overview", icon: Store },
  { key: "kyc", label: "KYC", icon: ShieldCheck },
  { key: "subscription", label: "Subscription", icon: CreditCard },
  { key: "features", label: "Features", icon: ToggleLeft },
  { key: "limits", label: "Rate limits", icon: Gauge },
  { key: "notify", label: "Notify", icon: Bell },
  { key: "activity", label: "Activity", icon: History },
] as const
type Tab = (typeof TABS)[number]["key"]

const LIMIT_LABEL: Record<string, string> = {
  ai_replies_per_minute: "AI replies per minute (whole store)",
  customer_messages_per_minute: "Messages per customer per minute",
  payment_qr_per_hour: "Payment QRs per hour",
  broadcasts_per_day: "Broadcast sends per day",
}
const DOC_LABEL: Record<string, string> = {
  registration_certificate: "Business registration certificate", pan_vat_certificate: "PAN / VAT certificate",
  owner_id_front: "Owner ID (front)", owner_id_back: "Owner ID (back)", other: "Other document",
}
const BIZ: Record<string, string> = { sole_proprietorship: "Sole proprietorship", partnership: "Partnership", private_limited: "Private limited", public_limited: "Public limited", ngo: "NGO / INGO", other: "Other" }
const IDT: Record<string, string> = { citizenship: "Citizenship", passport: "Passport", national_id: "National ID", driving_license: "Driving licence" }

export default function MerchantDetailPage() {
  return <Suspense fallback={null}><MerchantDetail /></Suspense>
}

function MerchantDetail() {
  const { id } = useParams<{ id: string }>()
  const sp = useSearchParams()
  const router = useRouter()
  const admin = useAdmin()
  const [d, setD] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)
  const tab = (TABS.find((t) => t.key === sp.get("tab"))?.key || "overview") as Tab

  const load = useCallback(() => adminFetch(`/api/admin/merchants/${id}`).then(({ ok, data }) => (ok ? setD(data) : setErr(data.error || "Couldn't load this merchant."))), [id])
  useEffect(() => { load() }, [load])

  if (err) return <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-[13px] text-rose-700">{err}</div>
  if (!d) return <div className="space-y-4"><Bone className="h-6 w-40" /><Bone className="h-24 rounded-2xl" /><Bone className="h-96 rounded-2xl" /></div>

  const m = d.merchant
  const left = daysUntil(m.current_period_end)

  return (
    <div className="space-y-5">
      <Link href="/admin/merchants" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft className="h-3.5 w-3.5" /> Merchants</Link>

      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200/70 bg-white p-5">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-[16px] font-bold text-white">{m.business_name?.slice(0, 2).toUpperCase()}</div>
          <div>
            <h1 className="flex flex-wrap items-center gap-2 text-[20px] font-bold text-slate-900">
              {m.business_name} <KycPill status={m.kyc_status} />
              {m.suspended_at && <Pill className="bg-rose-100 text-rose-700"><Ban className="h-3 w-3" /> Suspended</Pill>}
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-3 text-[12px] text-slate-500">
              <span className="flex items-center gap-1"><Mail className="h-3 w-3" /> {m.email || m.owner_email || "—"}</span>
              {m.phone && <span className="flex items-center gap-1"><Phone className="h-3 w-3" /> {m.phone}</span>}
              <span>Joined {dateFmt(m.created_at)}</span>
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-400">Plan</p>
          <p className="text-[16px] font-bold text-slate-900">{m.tier?.display_name}</p>
          <p className={cn("text-[12px]", left !== null && left < 0 ? "font-semibold text-rose-600" : left !== null && left <= 7 ? "font-semibold text-amber-600" : "text-slate-500")}>
            {m.current_period_end ? `${left !== null && left < 0 ? "Ended" : "Ends"} ${dateFmt(m.current_period_end)}` : "Free plan"}
          </p>
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200/70 bg-white p-1">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => router.replace(`/admin/merchants/${id}?tab=${t.key}`)}
            className={cn("flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-[13px] font-semibold transition", tab === t.key ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800")}>
            <t.icon className="h-3.5 w-3.5" /> {t.label}
            {t.key === "kyc" && m.kyc_status === "pending" && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />}
          </button>
        ))}
      </div>

      {tab === "overview" && <OverviewTab d={d} />}
      {tab === "kyc" && <KycTab d={d} id={id} canReview={can(admin?.role, "kyc.review")} reload={load} />}
      {tab === "subscription" && <SubscriptionTab d={d} id={id} canManage={can(admin?.role, "subscriptions.manage")} canSuspend={can(admin?.role, "merchants.suspend")} reload={load} />}
      {tab === "limits" && <LimitsTab d={d} id={id} canEdit={can(admin?.role, "merchants.limits")} reload={load} />}
      {tab === "features" && <FeaturesTab d={d} id={id} canEdit={can(admin?.role, "merchants.suspend")} reload={load} />}
      {tab === "notify" && <NotifyTab d={d} id={id} reload={load} />}
      {tab === "activity" && <ActivityTab d={d} />}
    </div>
  )
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-4 py-2 text-[13px]"><span className="text-slate-500">{k}</span><span className="text-right font-medium text-slate-800">{v ?? "—"}</span></div>
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0
  return (
    <div>
      <div className="mb-1 flex justify-between text-[12px]"><span className="font-medium text-slate-600">{label}</span><span className="text-slate-500">{limit === -1 ? `${used.toLocaleString()} · unlimited` : `${used.toLocaleString()} / ${limit.toLocaleString()}`}</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={cn("h-full rounded-full", pct >= 90 ? "bg-rose-500" : pct >= 75 ? "bg-amber-400" : "bg-indigo-500")} style={{ width: limit === -1 ? "100%" : `${pct}%`, opacity: limit === -1 ? 0.25 : 1 }} /></div>
    </div>
  )
}

function OverviewTab({ d }: { d: any }) {
  const m = d.merchant
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Panel title="Store">
        <div className="divide-y divide-slate-50 px-5 py-2">
          <Row k="Category" v={m.store_category} />
          <Row k="Owner login" v={m.owner_email} />
          <Row k="Last sign-in" v={dateFmt(m.owner_last_sign_in, true)} />
          <Row k="Team members" v={d.team.length} />
          <Row k="Website" v={m.website} />
          <Row k="Verified on" v={dateFmt(m.kyc_approved_at)} />
        </div>
      </Panel>
      <Panel title="This month's usage">
        <div className="space-y-4 p-5">
          <Meter label="AI replies" used={m.ai_replies_used || 0} limit={m.tier?.max_ai_replies ?? 0} />
          <Meter label="Automated orders" used={m.auto_orders_used || 0} limit={m.tier?.max_auto_orders ?? 0} />
          <Row k="Orders (30d)" v={`${d.orders30.count} · ${d.orders30.paid} paid`} />
          <Row k="GMV (30d)" v={npr(d.orders30.gmv)} />
        </div>
      </Panel>
      <Panel title="Connections">
        <div className="space-y-4 p-5">
          <div>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">Channels</p>
            {d.channels.length === 0 ? <p className="text-[13px] text-slate-500">None connected</p> : d.channels.map((c: any) => (
              <div key={c.platform} className="flex justify-between py-1 text-[13px]"><span className="capitalize text-slate-700">{c.platform}</span><Pill className={c.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}>{c.is_active ? "Active" : "Off"}</Pill></div>
            ))}
          </div>
          <div>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">Payment accounts</p>
            {d.payments.length === 0 ? <p className="text-[13px] text-slate-500">None connected</p> : d.payments.map((p: any) => (
              <div key={p.provider} className="flex justify-between py-1 text-[13px]"><span className="capitalize text-slate-700">{p.provider}{p.merchant_code ? ` · ${p.merchant_code}` : ""}</span>
                <Pill className={p.is_active ? "bg-emerald-50 text-emerald-700" : p.is_connected ? "bg-slate-100 text-slate-600" : "bg-slate-50 text-slate-400"}>{p.is_active ? "Collecting" : p.is_connected ? "Connected" : "Removed"}</Pill></div>
            ))}
          </div>
        </div>
      </Panel>
    </div>
  )
}

function KycTab({ d, id, canReview, reload }: { d: any; id: string; canReview: boolean; reload: () => void }) {
  const k = d.kyc
  const [decision, setDecision] = useState<null | "reject" | "resubmit">(null)
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [opening, setOpening] = useState<string | null>(null)

  if (!k) return <Panel><p className="p-8 text-center text-[13px] text-slate-500">This merchant hasn't started verification yet.</p></Panel>

  const open = async (path: string) => {
    setOpening(path)
    const { ok, data } = await adminFetch(`/api/admin/kyc-document?merchant=${id}&path=${encodeURIComponent(path)}`)
    setOpening(null)
    if (!ok) return toast.error(data.error || "Couldn't open the document.")
    window.open(data.url, "_blank", "noopener,noreferrer")
  }

  const decide = async (dec: "approve" | "reject" | "resubmit") => {
    setBusy(true)
    const { ok, data } = await adminFetch(`/api/admin/merchants/${id}/kyc`, { method: "POST", json: { decision: dec, reason: reason || undefined } })
    setBusy(false)
    if (!ok) return toast.error(data.error || "Couldn't save the decision.")
    toast.success(dec === "approve" ? "Merchant verified and notified." : "Decision sent to the merchant.")
    setDecision(null); setReason(""); reload()
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Panel title="Business" className="lg:col-span-2">
        <div className="grid gap-x-8 px-5 py-2 sm:grid-cols-2">
          <div className="divide-y divide-slate-50">
            <Row k="Legal name" v={k.legal_name} />
            <Row k="Type" v={BIZ[k.business_type] || k.business_type} />
            <Row k="Registration no." v={k.registration_number} />
            <Row k="PAN / VAT" v={k.pan_vat_number} />
          </div>
          <div className="divide-y divide-slate-50">
            <Row k="Owner" v={k.owner_full_name} />
            <Row k="Owner phone" v={k.owner_phone} />
            <Row k="ID" v={k.owner_id_type ? `${IDT[k.owner_id_type]} ····${k.owner_id_last4 || ""}` : null} />
            <Row k="Submitted" v={dateFmt(k.submitted_at, true)} />
          </div>
        </div>
        <div className="border-t border-slate-100 px-5 py-3 text-[13px]"><span className="text-slate-500">Registered address: </span><span className="font-medium text-slate-800">{k.registered_address || "—"}</span></div>
        <div className="border-t border-slate-100 p-5">
          <p className="mb-3 text-[11px] font-bold uppercase tracking-wide text-slate-400">Documents (links expire after 60 seconds; every view is logged)</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {(k.documents || []).map((doc: any) => (
              <button key={doc.path} onClick={() => open(doc.path)} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-left hover:border-indigo-200 hover:bg-indigo-50/40">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">{opening === doc.path ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4 text-slate-500" />}</span>
                <span className="min-w-0"><span className="block text-[13px] font-semibold text-slate-800">{DOC_LABEL[doc.type] || doc.type}</span><span className="block truncate text-[11px] text-slate-500">{doc.name}</span></span>
              </button>
            ))}
            {(!k.documents || k.documents.length === 0) && <p className="text-[13px] text-slate-500">No documents uploaded.</p>}
          </div>
        </div>
      </Panel>

      <Panel title="Decision">
        <div className="space-y-4 p-5">
          <div className="flex items-center justify-between"><span className="text-[13px] text-slate-500">Status</span><KycPill status={k.status} /></div>
          {k.reviewed_at && <Row k="Reviewed" v={dateFmt(k.reviewed_at, true)} />}
          {k.rejection_reason && <p className="rounded-xl bg-rose-50 p-3 text-[12px] text-rose-700"><b>Reason sent:</b> {k.rejection_reason}</p>}
          {canReview ? (
            <div className="space-y-2">
              <p className="text-[12px] text-slate-500">Check the documents match the business and owner. Approving unlocks automatic Fonepay/NepalPay QR with bank confirmation. Everything else works without verification.</p>
              <button disabled={busy || k.status === "approved"} onClick={() => decide("approve")} className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-[13px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Approve
              </button>
              <button disabled={busy} onClick={() => setDecision("resubmit")} className="flex w-full items-center justify-center gap-2 rounded-xl border border-orange-200 py-2.5 text-[13px] font-bold text-orange-700 hover:bg-orange-50 disabled:opacity-50"><RotateCcw className="h-4 w-4" /> Request changes</button>
              <button disabled={busy} onClick={() => setDecision("reject")} className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 py-2.5 text-[13px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><XCircle className="h-4 w-4" /> Reject</button>
            </div>
          ) : <p className="text-[12px] text-slate-500">Your role can view but not decide KYC.</p>}
        </div>
      </Panel>

      <Dialog open={!!decision} onClose={() => setDecision(null)} title={decision === "reject" ? "Reject verification" : "Request changes"}>
        <div className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Message to the merchant</span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} maxLength={500} className={cn(inputCls, "resize-none")}
              placeholder={decision === "reject" ? "e.g. The registration certificate belongs to a different business." : "e.g. Please upload a clearer photo of the back of the citizenship card."} />
          </label>
          <button disabled={busy || reason.trim().length < 5} onClick={() => decide(decision!)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-[13px] font-bold text-white hover:bg-slate-800 disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Send to merchant
          </button>
        </div>
      </Dialog>
    </div>
  )
}

function SubscriptionTab({ d, id, canManage, canSuspend, reload }: { d: any; id: string; canManage: boolean; canSuspend: boolean; reload: () => void }) {
  const m = d.merchant
  const [tierId, setTierId] = useState(m.tier?.id || "")
  const [end, setEnd] = useState(m.current_period_end ? new Date(m.current_period_end).toISOString().slice(0, 10) : "")
  const [reason, setReason] = useState("")
  const [stepUp, setStepUp] = useState<null | "plan" | "suspend" | "reactivate">(null)
  const [suspendReason, setSuspendReason] = useState("")
  const tier = d.tiers.find((t: any) => t.id === tierId)
  const paid = tier && Number(tier.price_npr) > 0

  const quickExtend = (days: number) => {
    const base = Math.max(Date.now(), m.current_period_end ? new Date(m.current_period_end).getTime() : Date.now())
    setEnd(new Date(base + days * 86_400_000).toISOString().slice(0, 10))
  }

  const run = async (code: string) => {
    if (stepUp === "plan") {
      const periodEnd = paid && end ? new Date(`${end}T23:59:59+05:45`).toISOString() : null
      const { ok, data } = await adminFetch(`/api/admin/merchants/${id}/subscription`, { method: "POST", json: { tierId, periodEnd, reason, code } })
      if (!ok) return data.error || "Couldn't change the plan."
      toast.success("Plan updated and merchant notified.")
    } else {
      const { ok, data } = await adminFetch(`/api/admin/merchants/${id}/status`, { method: "POST", json: { action: stepUp, reason: suspendReason || undefined, code } })
      if (!ok) return data.error || "Couldn't update the account."
      toast.success(stepUp === "suspend" ? "Merchant suspended." : "Merchant reactivated.")
      setSuspendReason("")
    }
    reload()
    return null
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Panel title="Change plan or period" className="lg:col-span-2">
        {canManage ? (
          <div className="space-y-4 p-5">
            <p className="text-[12px] text-slate-500">Use for refunds, comps, migrations or payments received outside Fonepay. Every change is audit-logged with your reason and needs a fresh 2FA code.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Plan</span>
                <select value={tierId} onChange={(e) => setTierId(e.target.value)} className={inputCls}>
                  {d.tiers.map((t: any) => <option key={t.id} value={t.id}>{t.display_name} · {npr(t.price_npr)}/mo</option>)}
                </select>
              </label>
              <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Active until {paid ? "*" : "(not needed for free plan)"}</span>
                <input type="date" disabled={!paid} value={end} onChange={(e) => setEnd(e.target.value)} className={inputCls} />
              </label>
            </div>
            {paid && <div className="flex flex-wrap gap-2">{[7, 30, 90, 365].map((n) => <button key={n} type="button" onClick={() => quickExtend(n)} className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12px] font-semibold text-slate-600 hover:bg-slate-50">+{n} days</button>)}</div>}
            <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Reason (kept in the audit log)</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Paid by bank transfer, ref 12345" className={inputCls} />
            </label>
            <button disabled={reason.trim().length < 5 || (paid && !end)} onClick={() => setStepUp("plan")} className="rounded-xl bg-slate-900 px-4 py-2.5 text-[13px] font-bold text-white hover:bg-slate-800 disabled:opacity-50">Save plan change</button>
          </div>
        ) : <p className="p-5 text-[13px] text-slate-500">Only finance and super admins can change plans.</p>}
        <div className="border-t border-slate-100">
          <p className="px-5 pt-4 text-[11px] font-bold uppercase tracking-wide text-slate-400">Plan payments</p>
          <table className="w-full text-left text-[12px]">
            <tbody className="divide-y divide-slate-50">
              {d.subscriptionPayments.length === 0 ? <tr><td className="px-5 py-4 text-slate-500">No payments yet.</td></tr> : d.subscriptionPayments.map((p: any) => (
                <tr key={p.reference}><td className="px-5 py-2.5 font-mono text-slate-500">{p.reference}</td><td className="px-5 py-2.5">{p.tier?.display_name} · {p.months} mo</td>
                  <td className="px-5 py-2.5 font-semibold">{npr(p.amount_npr)}</td>
                  <td className="px-5 py-2.5"><Pill className={p.status === "paid" ? "bg-emerald-50 text-emerald-700" : p.status === "awaiting_payment" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500"}>{p.status.replace("_", " ")}</Pill></td>
                  <td className="px-5 py-2.5 text-slate-500">{dateFmt(p.paid_at || p.created_at, true)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="space-y-4">
      <Panel title="Account status">
        <div className="space-y-3 p-5">
          {m.suspended_at ? (
            <>
              <p className="rounded-xl bg-rose-50 p-3 text-[12px] text-rose-700"><b>Suspended {dateFmt(m.suspended_at)}.</b> {m.suspension_reason}</p>
              {canSuspend && <button onClick={() => setStepUp("reactivate")} className="w-full rounded-xl bg-emerald-600 py-2.5 text-[13px] font-bold text-white hover:bg-emerald-700">Reactivate</button>}
            </>
          ) : (
            <>
              <p className="text-[12px] text-slate-500">Suspending pauses the AI, payment collection, sending and broadcasts immediately, and turns off their payment account.</p>
              {canSuspend && (
                <>
                  <input value={suspendReason} onChange={(e) => setSuspendReason(e.target.value)} maxLength={300} placeholder="Reason (sent to the merchant)" className={inputCls} />
                  <button disabled={suspendReason.trim().length < 5} onClick={() => setStepUp("suspend")} className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 py-2.5 text-[13px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><Ban className="h-4 w-4" /> Suspend merchant</button>
                </>
              )}
            </>
          )}
        </div>
      </Panel>

      <ReminderPanel m={m} id={id} reload={reload} />
      </div>

      <StepUpDialog open={!!stepUp} onClose={() => setStepUp(null)} action={run}
        title={stepUp === "plan" ? "Confirm plan change" : stepUp === "suspend" ? "Confirm suspension" : "Confirm reactivation"}
        description="Enter a fresh code from your authenticator app to confirm this change." />
    </div>
  )
}

function LimitsTab({ d, id, canEdit, reload }: { d: any; id: string; canEdit: boolean; reload: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(d.limits.keys.map((k: string) => [k, d.limits.overrides[k] === undefined ? "" : String(d.limits.overrides[k])])))
  const [step, setStep] = useState(false)
  const save = async (code: string) => {
    const overrides: Record<string, number | null> = {}
    for (const k of d.limits.keys) overrides[k] = vals[k] === "" ? null : Math.max(0, Math.floor(Number(vals[k])))
    const { ok, data } = await adminFetch(`/api/admin/merchants/${id}/limits`, { method: "POST", json: { overrides, code } })
    if (!ok) return data.error || "Couldn't save limits."
    toast.success("Limits updated. They apply within a minute.")
    reload()
    return null
  }
  return (
    <Panel title="Rate limits" action={canEdit && <button onClick={() => setStep(true)} className="rounded-lg bg-slate-900 px-3 py-1.5 text-[12px] font-bold text-white hover:bg-slate-800">Save</button>}>
      <p className="px-5 pt-4 text-[12px] text-slate-500">Plan defaults protect AI spend, WhatsApp quality and payment providers. Leave a field empty to use the plan default; 0 blocks it entirely.</p>
      <div className="divide-y divide-slate-50 p-5">
        {d.limits.keys.map((k: string) => (
          <div key={k} className="grid items-center gap-3 py-3 sm:grid-cols-[1fr_140px_140px]">
            <div><p className="text-[13px] font-semibold text-slate-800">{LIMIT_LABEL[k] || k}</p><p className="text-[11px] text-slate-500">Effective now: {d.limits.effective[k]}</p></div>
            <p className="text-[12px] text-slate-500">Plan default: <b>{d.limits.defaults[k]}</b></p>
            <input type="number" min={0} disabled={!canEdit} value={vals[k]} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} placeholder="Default" className={inputCls} />
          </div>
        ))}
      </div>
      <StepUpDialog open={step} onClose={() => setStep(false)} action={save} title="Confirm limit change" description="Enter a fresh code from your authenticator app." />
    </Panel>
  )
}

function ReminderPanel({ m, id, reload }: { m: any; id: string; reload: () => void }) {
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const left = daysUntil(m.current_period_end)
  const send = async () => {
    setBusy(true)
    const { ok, data } = await adminFetch(`/api/admin/merchants/${id}/reminder`, { method: "POST", json: { note: note.trim() || undefined } })
    setBusy(false)
    if (!ok) return toast.error(data.error || "Couldn't send the reminder.")
    toast.success("Reminder sent to the merchant's dashboard and email.")
    setNote(""); reload()
  }
  return (
    <Panel title="Payment reminder">
      <div className="space-y-3 p-5">
        <p className="text-[12px] text-slate-500">
          {m.current_period_end ? (left !== null && left < 0 ? `Plan ended ${Math.abs(left)} day${Math.abs(left) === 1 ? "" : "s"} ago.` : `Plan renews ${dateFmt(m.current_period_end)}${left !== null ? ` (${left} day${left === 1 ? "" : "s"})` : ""}.`) : "No paid period on record."}
          {" "}Sends an in-app and email reminder that links to Billing.
        </p>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Optional note, e.g. bank details" className={inputCls} />
        <button disabled={busy} onClick={send} className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-2.5 text-[13px] font-bold text-white hover:bg-amber-600 disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />} Send payment reminder
        </button>
      </div>
    </Panel>
  )
}

const FEATURE_HINT: Record<Feature, string> = {
  ai: "Torcia AI stops replying. Customers still reach the inbox and the team can answer by hand.",
  broadcasts: "The store can't send broadcasts.",
  payments: "No payment QRs (dynamic or static). Existing orders are unaffected.",
  channels: "The store can't connect new channels. Connected ones keep working.",
}

function FeaturesTab({ d, id, canEdit, reload }: { d: any; id: string; canEdit: boolean; reload: () => void }) {
  const r = d.restrictions || {}
  const [target, setTarget] = useState<null | { feature: Feature; off: boolean }>(null)
  const [reason, setReason] = useState("")
  const [step, setStep] = useState(false)
  const run = async (code: string) => {
    if (!target) return null
    const { ok, data } = await adminFetch(`/api/admin/merchants/${id}/restrictions`, { method: "POST", json: { ...target, reason: reason.trim() || undefined, code } })
    if (!ok) return data.error || "Couldn't save."
    toast.success(`${FEATURE_LABEL[target.feature]} ${target.off ? "switched off" : "switched back on"}. The merchant was notified.`)
    setTarget(null); setReason(""); reload()
    return null
  }
  return (
    <Panel title="Feature switches">
      {!d.restrictionsReady && <p className="mx-5 mt-4 rounded-xl bg-amber-50 p-3 text-[12px] text-amber-700">Needs migration 20261210120000 before switches can be saved.</p>}
      <p className="px-5 pt-4 text-[12px] text-slate-500">Switch off one feature without suspending the whole store. The merchant sees the reason in their dashboard and gets an email. Each change needs a fresh 2FA code.</p>
      <ul className="divide-y divide-slate-100">
        {FEATURES.map((f) => {
          const off = !!r[f]?.off
          return (
            <li key={f} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">{FEATURE_LABEL[f]}
                  <Pill className={off ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}>{off ? "Off" : "On"}</Pill></p>
                <p className="mt-0.5 text-[12px] text-slate-500">{off ? `Reason: ${r[f]?.reason || "none given"}${r[f]?.by ? ` · by ${r[f].by}` : ""}${r[f]?.at ? ` · ${dateFmt(r[f].at)}` : ""}` : FEATURE_HINT[f]}</p>
              </div>
              {canEdit && d.restrictionsReady && (
                <button onClick={() => { setTarget({ feature: f, off: !off }); setReason("") }}
                  className={cn("rounded-xl px-3.5 py-2 text-[12px] font-bold", off ? "bg-emerald-600 text-white hover:bg-emerald-700" : "border border-rose-200 text-rose-700 hover:bg-rose-50")}>
                  {off ? "Switch on" : "Switch off"}
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {!canEdit && <p className="px-5 pb-4 text-[12px] text-slate-400">Only admins and super admins can change feature switches.</p>}
      <Dialog open={!!target && !step} onClose={() => setTarget(null)} title={target ? `${target.off ? "Switch off" : "Switch on"} ${FEATURE_LABEL[target.feature]}` : ""}>
        {target && (
          <div className="space-y-3">
            <p className="text-[13px] text-slate-600">{target.off ? FEATURE_HINT[target.feature] : "The feature starts working again immediately."}</p>
            {target.off && <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason (shown to the merchant)" className={inputCls} autoFocus />}
            <button disabled={target.off && reason.trim().length < 5} onClick={() => setStep(true)} className="w-full rounded-xl bg-slate-900 py-2.5 text-[13px] font-bold text-white hover:bg-slate-800 disabled:opacity-50">Continue</button>
          </div>
        )}
      </Dialog>
      <StepUpDialog open={step} onClose={() => { setStep(false); setTarget(null) }} action={run} title="Confirm feature change" description="Enter a fresh code from your authenticator app." />
    </Panel>
  )
}

function NotifyTab({ d, id, reload }: { d: any; id: string; reload: () => void }) {
  const [f, setF] = useState({ title: "", body: "", severity: "info", email: true, link: "" })
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    const { ok, data } = await adminFetch(`/api/admin/merchants/${id}/notify`, { method: "POST", json: { ...f, link: f.link || undefined } })
    setBusy(false)
    if (!ok) return toast.error(data.error || "Couldn't send.")
    toast.success("Sent to the merchant's dashboard" + (f.email ? " and email." : "."))
    setF({ title: "", body: "", severity: "info", email: true, link: "" }); reload()
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Send a notification">
        <div className="space-y-3 p-5">
          <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={160} placeholder="Title" className={inputCls} />
          <textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} rows={4} maxLength={2000} placeholder="Message" className={cn(inputCls, "resize-none")} />
          <div className="grid gap-3 sm:grid-cols-2">
            <select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })} className={inputCls}>
              <option value="info">Info</option><option value="success">Success</option><option value="warning">Warning</option><option value="critical">Critical</option>
            </select>
            <input value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} placeholder="/dashboard/billing (optional)" className={inputCls} />
          </div>
          <label className="flex items-center gap-2 text-[12px] text-slate-600"><input type="checkbox" checked={f.email} onChange={(e) => setF({ ...f, email: e.target.checked })} /> Also email the merchant</label>
          <button disabled={busy || f.title.trim().length < 3} onClick={send} className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-[13px] font-bold text-white hover:bg-indigo-700 disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send</button>
        </div>
      </Panel>
      <Panel title="Recent notifications">
        <ul className="divide-y divide-slate-50">
          {d.notifications.length === 0 ? <li className="p-5 text-[13px] text-slate-500">None yet.</li> : d.notifications.map((n: any) => (
            <li key={n.id} className="flex items-start justify-between gap-3 px-5 py-3">
              <span className="min-w-0"><span className="block truncate text-[13px] font-semibold text-slate-800">{n.title}</span><span className="text-[11px] text-slate-500">{n.kind.replace(/_/g, " ")} · {dateFmt(n.created_at, true)}{n.emailed ? " · emailed" : ""}</span></span>
              <Pill className={n.read_at ? "bg-slate-100 text-slate-500" : "bg-indigo-50 text-indigo-700"}>{n.read_at ? "Read" : "Unread"}</Pill>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  )
}

function ActivityTab({ d }: { d: any }) {
  return (
    <Panel title="Audit trail">
      <ul className="divide-y divide-slate-50">
        {d.audit.length === 0 ? <li className="p-5 text-[13px] text-slate-500">No activity recorded.</li> : d.audit.map((a: any, i: number) => (
          <li key={i} className="flex items-start justify-between gap-4 px-5 py-3">
            <span className="min-w-0">
              <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-800"><MessageSquare className="h-3.5 w-3.5 text-slate-400" /> {a.action}</span>
              <span className="mt-0.5 block truncate font-mono text-[11px] text-slate-500">{JSON.stringify(a.details)}</span>
            </span>
            <span className="shrink-0 text-right text-[11px] text-slate-500">{a.actor_type}<br />{dateFmt(a.created_at, true)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
