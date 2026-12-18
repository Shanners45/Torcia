"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { CreditCard, Eye, EyeOff, CheckCircle2, Trash2, Lock, AlertTriangle, QrCode, Loader2, Edit3, X, ShieldCheck, Radio, Info } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { PageHeaderSkeleton, CardGridSkeleton } from "@/components/dashboard/skeletons"
import { cn } from "@/lib/utils"
import { StaticQrCard } from "@/components/dashboard/static-qr-card"
import { supportsLocalQr } from "@/lib/business"
import { feePct, formatPct } from "@/lib/fees"

type Provider = "nepalpay" | "fonepay"
type Cred = { provider: Provider; merchant_code: string | null; is_connected: boolean; is_active: boolean; last_login_at: string | null }

const META: Record<Provider, { name: string; color: string; portal: string; userLabel: string; blurb: string }> = {
  nepalpay: { name: "NepalPay", color: "bg-blue-500", portal: "business.nepalpay.com.np", userLabel: "NepalPay business username", blurb: "NQR codes any Nepali bank or wallet app can scan." },
  fonepay: { name: "Fonepay", color: "bg-red-500", portal: "merchant.fonepay.com", userLabel: "Fonepay merchant username", blurb: "Fonepay dynamic QR, accepted by every Fonepay-network bank and wallet." },
}

export default function PaymentSetupPage() {
  const supabase = useMemo(() => createClient(), [])
  const { merchant, role, tier } = useMerchant()
  const [creds, setCreds] = useState<Record<Provider, Cred | null>>({ nepalpay: null, fonepay: null })
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Provider | null>(null)
  const [form, setForm] = useState({ username: "", password: "", show: false })
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [switching, setSwitching] = useState(false)
  const [testing, setTesting] = useState<Provider | null>(null)
  const [qr, setQr] = useState<{ provider: Provider; image: string } | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<Provider | null>(null)

  const canEdit = role === "admin" || role === "sub_admin"

  const load = useCallback(async () => {
    if (!merchant) return
    const { data, error } = await supabase.from("payment_credentials")
      // Never request encrypted credentials or bank session tokens in the browser.
      .select("provider, merchant_code, is_connected, is_active, last_login_at")
      .eq("merchant_id", merchant.id)
    if (error) toast.error("Couldn't load payment settings.")
    const next: Record<Provider, Cred | null> = { nepalpay: null, fonepay: null }
    for (const c of (data || []) as Cred[]) if (c.provider === "nepalpay" || c.provider === "fonepay") next[c.provider] = c
    setCreds(next)
    setLoading(false)
  }, [merchant, supabase])

  useEffect(() => { load() }, [load])

  const verified = !merchant?.kyc_status || merchant.kyc_status === "approved"
  const localQr = supportsLocalQr(merchant?.country)
  // A lapsed paid plan is charged at the Free plan's rate (same rule as the database).
  const lapsed = Number(tier?.price_npr) > 0 && (!merchant?.current_period_end || new Date(merchant.current_period_end).getTime() < Date.now())
  const fee = lapsed ? feePct("starter") : feePct(tier)
  const collecting: Provider | null = (["nepalpay", "fonepay"] as Provider[]).find((p) => creds[p]?.is_connected && creds[p]?.is_active) || null

  const startEdit = (p: Provider) => { setEditing(p); setForm({ username: "", password: "", show: false }); setError(null) }

  const connect = async () => {
    if (!editing || !merchant) return
    setConnecting(true); setError(null)
    try {
      const res = await fetch("/api/payment/connect", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: editing, username: form.username, password: form.password, merchantId: merchant.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) { setError(data.message || "Couldn't connect."); return }
      toast.success(`${META[editing].name} connected${data.active ? " and now collecting customer payments" : ""}.`)
      setEditing(null); setForm({ username: "", password: "", show: false })
      load()
    } catch {
      setError("Network error. Please try again.")
    } finally {
      setConnecting(false)
    }
  }

  const choose = async (p: Provider | null) => {
    if (!merchant) return
    setSwitching(true)
    const res = await fetch("/api/payment/provider", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ merchantId: merchant.id, provider: p }) })
    const data = await res.json().catch(() => ({}))
    setSwitching(false)
    if (!res.ok || !data.success) return toast.error(data.message || "Couldn't switch.")
    toast.success(p ? `Customers will now pay with ${META[p].name}.` : "QR payments paused. Torcia AI will hand payment requests to you.")
    load()
  }

  const disconnect = async (p: Provider) => {
    setConfirmRemove(null)
    if (!merchant) return
    const res = await fetch("/api/payment/connect", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ merchantId: merchant.id, provider: p }) })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.success) return toast.error(data.message || "Couldn't disconnect.")
    toast.success(`${META[p].name} disconnected and its saved login deleted.`)
    load()
  }

  const testQr = async (p: Provider) => {
    if (!merchant) return
    setTesting(p)
    try {
      const res = await fetch("/api/payment/generate-qr", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: p, amount: 1, merchantId: merchant.id }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) return toast.error(data.message || "Couldn't create a test QR.")
      setQr({ provider: p, image: data.image })
    } finally {
      setTesting(null)
    }
  }

  if (loading || !merchant) return <div className="mx-auto max-w-4xl space-y-6"><PageHeaderSkeleton /><CardGridSkeleton cards={2} cols={2} /></div>

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      <div>
        <h1 className="text-[28px] font-bold tracking-tight text-slate-900">Payments</h1>
        <p className="mt-1 text-[14px] text-slate-500">How customers pay when Torcia AI takes an order. Use your own QR right away; verified businesses can switch on automatic QR that confirms payments with the bank.</p>
      </div>

      {!verified && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-5 py-4 text-[13px] text-indigo-800">
          <span><b>Automatic QR unlocks after verification.</b> Until then, Torcia AI sends your own payment QR below and you confirm each payment.</span>
          {canEdit && <a href="/dashboard/settings?tab=verification" className="shrink-0 rounded-xl bg-white px-3 py-1.5 text-[12px] font-bold text-indigo-700 shadow-sm">Verify business</a>}
        </div>
      )}

      <StaticQrCard canEdit={canEdit} primary={!collecting} />

      {localQr ? <>
      <h2 className="pt-2 text-[15px] font-bold text-slate-900">Automatic QR <span className="ml-1 text-[12px] font-medium text-slate-500">· confirmed by the bank, for verified businesses</span></h2>

      <div role="note" className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-5 py-4 text-[13px] text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <div>
          <p><b className="text-slate-800">Dynamic QR works only for KYC-verified accounts.</b> Until your business is verified, customers pay with your own QR above.</p>
          <p className="mt-1">Torcia charges {formatPct(fee)} of each payment confirmed through dynamic QR (Fonepay or NepalPay) on your plan. Fees are added to your bill at the end of each month. <a href="/dashboard/billing" className="font-semibold text-indigo-600 hover:text-indigo-700">See plans</a></p>
        </div>
      </div>

      {/* Collecting status */}
      <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-4",
        collecting ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50")}>
        <div className="flex items-center gap-3">
          {collecting ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <AlertTriangle className="h-5 w-5 text-amber-600" />}
          <div>
            <p className={cn("text-[14px] font-bold", collecting ? "text-emerald-800" : "text-amber-800")}>
              {collecting ? `Collecting payments with ${META[collecting].name}` : "Automatic QR is off"}
            </p>
            <p className={cn("text-[12px]", collecting ? "text-emerald-700" : "text-amber-700")}>
              {collecting ? "Every AI order gets a one-time QR. Orders are marked paid only after the bank confirms." : verified ? "Connect NepalPay or Fonepay below for automatic payment confirmation." : "Available once your business is verified."}
            </p>
          </div>
        </div>
        {collecting && canEdit && (
          <button onClick={() => choose(null)} disabled={switching} className="rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-[12px] font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50">
            Pause payments
          </button>
        )}
      </div>

      <div className={cn("grid gap-5 md:grid-cols-2", !verified && "pointer-events-none select-none opacity-60")} aria-disabled={!verified}>
        {(["nepalpay", "fonepay"] as Provider[]).map((p) => {
          const c = creds[p]
          const connected = !!c?.is_connected
          const isCollecting = collecting === p
          return (
            <div key={p} className={cn("flex flex-col rounded-[24px] border bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)] transition",
              isCollecting ? "border-emerald-300 ring-4 ring-emerald-50" : "border-slate-100")}>
              <div className="mb-4 flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={cn("flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-sm", META[p].color)}><CreditCard className="h-6 w-6" /></div>
                  <div>
                    <h3 className="text-[16px] font-bold text-slate-900">{META[p].name}</h3>
                    <p className="text-[12px] text-slate-500">{META[p].blurb}</p>
                  </div>
                </div>
                {isCollecting ? (
                  <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700"><Radio className="h-3 w-3" /> Collecting</span>
                ) : connected ? (
                  <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">Connected</span>
                ) : (
                  <span className="shrink-0 rounded-full bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-400 ring-1 ring-slate-100">Not connected</span>
                )}
              </div>

              {connected ? (
                <div className="mb-4 space-y-2 rounded-2xl bg-slate-50 p-4 text-[12px]">
                  {c?.merchant_code && <p className="flex justify-between"><span className="text-slate-500">Merchant code</span><span className="font-mono font-bold text-slate-800">{c.merchant_code}</span></p>}
                  <p className="flex justify-between"><span className="text-slate-500">Last verified</span><span className="font-medium text-slate-700">{c?.last_login_at ? new Date(c.last_login_at).toLocaleString() : "—"}</span></p>
                  <p className="flex items-center gap-1.5 text-slate-500"><Lock className="h-3.5 w-3.5 text-emerald-500" /> Login stored encrypted (AES-256-GCM). Only our payment server can read it.</p>
                </div>
              ) : (
                <p className="mb-4 flex-1 text-[13px] text-slate-500">Use the login you use for <span className="font-semibold text-slate-700">{META[p].portal}</span>.</p>
              )}

              {canEdit && (
                <div className="mt-auto flex flex-wrap gap-2">
                  {connected ? (
                    <>
                      {!isCollecting && (
                        <button onClick={() => choose(p)} disabled={switching}
                          className="flex items-center gap-1.5 rounded-xl bg-[#6366F1] px-3.5 py-2 text-[12px] font-bold text-white hover:bg-indigo-600 disabled:opacity-50">
                          <Radio className="h-3.5 w-3.5" /> Collect with {META[p].name}
                        </button>
                      )}
                      <button onClick={() => testQr(p)} disabled={testing === p}
                        className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-[12px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                        {testing === p ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <QrCode className="h-3.5 w-3.5" />} Test QR (Rs. 1)
                      </button>
                      <button onClick={() => startEdit(p)} className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-[12px] font-bold text-slate-700 hover:bg-slate-50">
                        <Edit3 className="h-3.5 w-3.5" /> Update login
                      </button>
                      <button onClick={() => setConfirmRemove(p)} aria-label={`Disconnect ${META[p].name}`} className="ml-auto rounded-xl p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>
                    </>
                  ) : (
                    <button onClick={() => startEdit(p)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#6366F1] py-2.5 text-[13px] font-bold text-white hover:bg-indigo-600">
                      <Lock className="h-4 w-4" /> Connect {META[p].name}
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
        <h3 className="mb-3 flex items-center gap-2 text-[14px] font-bold text-slate-900"><ShieldCheck className="h-4 w-4 text-[#6366F1]" /> How payments are kept safe</h3>
        <ul className="grid gap-2 text-[12px] text-slate-600 sm:grid-cols-2">
          <li>• Each order gets its own QR for the exact amount, valid for 5 minutes.</li>
          <li>• An order is marked paid only when your bank's statement shows that QR's payment.</li>
          <li>• Customer screenshots never mark an order paid. They're flagged for you to check.</li>
          <li>• Underpayments and unclear matches are held for your review, never auto-accepted.</li>
        </ul>
      </div>
      </> : (
        <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[13px] text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          <span>Bank-confirmed automatic QR (Fonepay, NepalPay) is only available for stores in Nepal. Torcia AI sends the payment QR above, and customers can also pay by bank transfer or cash on delivery as set in AI settings. Your store country is {merchant?.country || "not set"}; change it in Account settings.</span>
        </div>
      )}

      {/* Connect / update */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]" onClick={() => !connecting && setEditing(null)}>
          <form className="page-enter w-full max-w-md rounded-[24px] bg-white shadow-2xl" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); connect() }}>
            <div className="flex items-center justify-between border-b border-slate-100 p-6">
              <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Lock className="h-5 w-5 text-[#6366F1]" /> {creds[editing]?.is_connected ? "Update" : "Connect"} {META[editing].name}</h3>
              <button type="button" onClick={() => setEditing(null)} aria-label="Close" className="rounded-xl p-2 text-slate-400 hover:bg-slate-50"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-4 p-6">
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">{META[editing].userLabel}</span>
                <input autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} maxLength={120}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[14px] focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100" />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Password</span>
                <div className="relative">
                  <input type={form.show ? "text" : "password"} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} maxLength={200}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 pr-12 text-[14px] focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100" />
                  <button type="button" onClick={() => setForm({ ...form, show: !form.show })} aria-label={form.show ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-slate-400 hover:text-slate-600">{form.show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                </div>
              </label>
              <p className="flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-[11px] text-slate-500">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-400" /> We check this login with {META[editing].name} before saving. Torcia staff can never see your password.
              </p>
              {error && <p className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-[12px] font-semibold text-rose-600"><AlertTriangle className="h-4 w-4 shrink-0" /> {error}</p>}
              <button type="submit" disabled={connecting || form.username.trim().length < 3 || form.password.length < 4}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#6366F1] py-3 text-[14px] font-bold text-white hover:bg-indigo-600 disabled:opacity-50">
                {connecting ? <><Loader2 className="h-4 w-4 animate-spin" /> Checking with {META[editing].name}…</> : "Verify & save"}
              </button>
            </div>
          </form>
        </div>
      )}

      {qr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]" onClick={() => setQr(null)}>
          <div className="page-enter w-full max-w-sm rounded-[24px] bg-white p-6 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-slate-900">{META[qr.provider].name} test QR · Rs. 1</h3>
            <p className="mt-1 text-[12px] text-slate-500">Scan with any banking app to check the QR works. This test doesn't create an order.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr.image} alt="Test payment QR" className="mx-auto my-5 h-64 w-64 rounded-2xl bg-slate-50 object-contain p-2" />
            <button onClick={() => setQr(null)} className="w-full rounded-xl bg-[#6366F1] py-3 text-[14px] font-bold text-white hover:bg-indigo-600">Close</button>
          </div>
        </div>
      )}

      {confirmRemove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]" onClick={() => setConfirmRemove(null)}>
          <div className="page-enter w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[16px] font-bold text-slate-900">Disconnect {META[confirmRemove].name}?</h3>
            <p className="mt-2 text-[13px] text-slate-500">The saved login is deleted. {collecting === confirmRemove ? "Torcia AI will stop sending payment QRs until you connect an account again." : ""}</p>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setConfirmRemove(null)} className="flex-1 rounded-xl bg-slate-100 py-2.5 text-[13px] font-bold text-slate-600 hover:bg-slate-200">Cancel</button>
              <button onClick={() => disconnect(confirmRemove)} className="flex-1 rounded-xl bg-rose-500 py-2.5 text-[13px] font-bold text-white hover:bg-rose-600">Disconnect</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
