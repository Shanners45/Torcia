"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { QrCode, Upload, Loader2, Trash2, Info } from "lucide-react"
import { cn } from "@/lib/utils"

type Qr = { label: string; accountName: string; note: string; url: string | null }

/**
 * The merchant's own payment QR (eSewa, Khalti, Fonepay, bank…). Torcia AI sends it with the exact
 * amount when automatic QR isn't available; the merchant confirms each payment on the Orders page.
 */
export function StaticQrCard({ canEdit, primary }: { canEdit: boolean; primary: boolean }) {
  const [qr, setQr] = useState<Qr | null | undefined>(undefined)
  const [form, setForm] = useState({ label: "", accountName: "", note: "" })
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = () => fetch("/api/payment/static-qr", { cache: "no-store" }).then((r) => r.json()).then((d) => {
    setQr(d.qr || null)
    if (d.qr) setForm({ label: d.qr.label, accountName: d.qr.accountName, note: d.qr.note })
  }).catch(() => setQr(null))
  useEffect(() => { load() }, [])

  const pick = (f: File) => {
    if (!["image/png", "image/jpeg", "image/webp"].includes(f.type)) return toast.error("Use a PNG, JPG or WebP image.")
    if (f.size > 2 * 1024 * 1024) return toast.error("The image must be 2 MB or smaller.")
    setFile(f)
    setPreview(URL.createObjectURL(f))
  }

  const save = async () => {
    setSaving(true)
    const body = new FormData()
    body.append("label", form.label); body.append("accountName", form.accountName); body.append("note", form.note)
    if (file) body.append("file", file)
    const res = await fetch("/api/payment/static-qr", { method: "POST", body })
    const data = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) return toast.error(data.error || "Couldn't save.")
    toast.success("Payment QR saved. Torcia AI will send it when customers order.")
    setFile(null); setPreview(null); setEditing(false); load()
  }

  const remove = async () => {
    const res = await fetch("/api/payment/static-qr", { method: "DELETE" })
    if (!res.ok) return toast.error("Couldn't remove it.")
    toast.success("Payment QR removed.")
    setForm({ label: "", accountName: "", note: "" }); setEditing(false); load()
  }

  const input = "w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[13px] focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
  const showForm = canEdit && (editing || qr === null)

  return (
    <div className={cn("rounded-[24px] border bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)]", primary ? "border-emerald-300 ring-4 ring-emerald-50" : "border-slate-100")}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm"><QrCode className="h-6 w-6" /></div>
          <div>
            <h3 className="text-[16px] font-bold text-slate-900">Your payment QR</h3>
            <p className="text-[12px] text-slate-500">Any QR you already use: eSewa, Khalti, Fonepay, bank. Works without verification.</p>
          </div>
        </div>
        {qr && primary && <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700">Collecting</span>}
      </div>

      {qr === undefined ? <div className="shimmer h-28 rounded-2xl" /> : showForm ? (
        <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
          <button type="button" onClick={() => fileRef.current?.click()}
            className="flex aspect-square flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 text-slate-400 hover:border-indigo-300 hover:text-indigo-500">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {preview || qr?.url ? <img src={preview || qr!.url!} alt="Payment QR" className="h-full w-full object-contain p-2" /> : <><Upload className="h-6 w-6" /><span className="text-[11px] font-semibold">Upload QR</span></>}
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = "" }} />
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <input value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} maxLength={100} placeholder="Account name (shown to customers) *" className={input} />
              <input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} maxLength={60} placeholder="Wallet or bank, e.g. eSewa" className={input} />
            </div>
            <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={300} placeholder="Optional note, e.g. Add your order number in remarks" className={input} />
            <div className="flex gap-2">
              <button onClick={save} disabled={saving || !form.accountName.trim() || (!qr && !file)}
                className="flex items-center gap-2 rounded-xl bg-[#6366F1] px-4 py-2 text-[13px] font-bold text-white hover:bg-indigo-600 disabled:opacity-50">
                {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save
              </button>
              {qr && <button onClick={() => { setEditing(false); setFile(null); setPreview(null) }} className="rounded-xl px-3 py-2 text-[13px] font-semibold text-slate-500 hover:bg-slate-50">Cancel</button>}
            </div>
          </div>
        </div>
      ) : qr ? (
        <div className="flex flex-wrap items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr.url && <img src={qr.url} alt="Payment QR" className="h-28 w-28 rounded-2xl border border-slate-200 object-contain p-1.5" />}
          <div className="min-w-0 flex-1 text-[13px]">
            <p className="font-bold text-slate-900">{qr.accountName}</p>
            {qr.label && <p className="text-slate-500">{qr.label}</p>}
            {qr.note && <p className="mt-1 text-[12px] text-slate-500">{qr.note}</p>}
          </div>
          {canEdit && (
            <div className="flex gap-2">
              <button onClick={() => setEditing(true)} className="rounded-xl border border-slate-200 px-3 py-2 text-[12px] font-bold text-slate-700 hover:bg-slate-50">Change</button>
              <button onClick={remove} aria-label="Remove payment QR" className="rounded-xl p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>
            </div>
          )}
        </div>
      ) : <p className="text-[13px] text-slate-500">No payment QR yet. Ask the store owner to add one.</p>}

      <p className="mt-4 flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-[11px] text-slate-500">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-400" /> With this QR, Torcia can't see the payment arrive. Check your account, then press "Confirm payment received" on the order. Screenshots alone never mark an order paid.
      </p>
    </div>
  )
}
