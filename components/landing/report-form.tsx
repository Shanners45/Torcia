"use client"

import { useState } from "react"
import { Send, Loader2, CheckCircle2 } from "lucide-react"

const field = "w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 transition-all placeholder:text-slate-400 focus:border-rose-400 focus:outline-none focus:ring-4 focus:ring-rose-100"

export function ReportForm() {
  const [f, setF] = useState({ name: "", email: "", merchant: "", details: "", proofUrl: "", website: "" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    const res = await fetch("/api/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setBusy(false)
    if (!res || !res.ok) return setError(data?.error || "Couldn't send your report. Please try again.")
    setDone(true)
  }

  if (done) {
    return (
      <div className="py-10 text-center">
        <CheckCircle2 className="mx-auto mb-4 h-12 w-12 text-emerald-500" />
        <h2 className="text-xl font-bold text-slate-900">Report received</h2>
        <p className="mt-2 text-slate-500">Our trust and safety team will review it and may contact you by email.</p>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        <label className="block"><span className="mb-2 block text-sm font-semibold text-slate-700">Your name</span>
          <input required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} /></label>
        <label className="block"><span className="mb-2 block text-sm font-semibold text-slate-700">Your email</span>
          <input required type="email" maxLength={160} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className={field} /></label>
      </div>
      <label className="block"><span className="mb-2 block text-sm font-semibold text-slate-700">Merchant name or page link</span>
        <input required minLength={2} maxLength={200} value={f.merchant} onChange={(e) => setF({ ...f, merchant: e.target.value })} placeholder="Business name or page link" className={field} /></label>
      <label className="block"><span className="mb-2 block text-sm font-semibold text-slate-700">What happened?</span>
        <textarea required minLength={20} maxLength={3000} rows={5} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} placeholder="Dates, amounts, order numbers and anything else that helps us investigate." className={`${field} resize-none`} /></label>
      <label className="block"><span className="mb-2 block text-sm font-semibold text-slate-700">Link to proof (optional)</span>
        <input type="url" maxLength={500} value={f.proofUrl} onChange={(e) => setF({ ...f, proofUrl: e.target.value })} placeholder="https://…" className={field} /></label>
      {/* Honeypot: hidden from people, filled in by bots */}
      <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} className="absolute -left-[9999px] h-0 w-0 opacity-0" name="website" />
      {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{error}</p>}
      <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 py-4 font-bold text-white shadow-lg shadow-rose-600/20 transition-all hover:bg-rose-700 disabled:opacity-60">
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />} Submit report
      </button>
    </form>
  )
}
