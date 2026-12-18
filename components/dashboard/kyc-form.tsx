"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { ShieldCheck, Upload, FileText, CheckCircle2, Clock, AlertTriangle, Loader2, X, Lock, Building2, UserRound } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { PageHeaderSkeleton, Bone } from "@/components/dashboard/skeletons"
import { cn } from "@/lib/utils"

type Doc = { type: string; path: string; name: string }
const DOCS: { type: string; label: string; hint: string; required: boolean }[] = [
  { type: "registration_certificate", label: "Business registration certificate", hint: "Company/firm registration (OCR, ward or municipality)", required: true },
  { type: "pan_vat_certificate", label: "PAN / VAT certificate", hint: "Issued by the Inland Revenue Department", required: true },
  { type: "owner_id_front", label: "Owner ID: front", hint: "Citizenship, passport, national ID or licence", required: true },
  { type: "owner_id_back", label: "Owner ID: back", hint: "If your ID has a back side", required: false },
  { type: "other", label: "Other (optional)", hint: "Anything that helps us verify faster", required: false },
]
const MAX = 8 * 1024 * 1024
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf" }

const EMPTY = {
  legal_name: "", business_type: "sole_proprietorship", registration_number: "", pan_vat_number: "", registered_address: "",
  owner_full_name: "", owner_phone: "", owner_id_type: "citizenship", owner_id_number: "",
}

export function KycForm({ embedded = false }: { embedded?: boolean }) {
  const supabase = useMemo(() => createClient(), [])
  const { merchant, role, refreshMerchant } = useMerchant()
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState<string>("draft")
  const [info, setInfo] = useState<{ rejection_reason?: string | null; submitted_at?: string | null; owner_id_last4?: string | null }>({})
  const [form, setForm] = useState(EMPTY)
  const [docs, setDocs] = useState<Doc[]>([])
  const [uploading, setUploading] = useState<string | null>(null)
  const [saving, setSaving] = useState<null | "draft" | "submit">(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const pendingType = useRef<string>("")

  const canEdit = (role === "admin") && !["pending", "approved"].includes(status)

  useEffect(() => {
    if (!merchant) return
    fetch("/api/kyc", { cache: "no-store" }).then((r) => r.json()).then(({ kyc }) => {
      if (kyc) {
        setStatus(kyc.status)
        setInfo({ rejection_reason: kyc.rejection_reason, submitted_at: kyc.submitted_at, owner_id_last4: kyc.owner_id_last4 })
        setForm({
          legal_name: kyc.legal_name || "", business_type: kyc.business_type || "sole_proprietorship", registration_number: kyc.registration_number || "",
          pan_vat_number: kyc.pan_vat_number || "", registered_address: kyc.registered_address || "", owner_full_name: kyc.owner_full_name || "",
          owner_phone: kyc.owner_phone || "", owner_id_type: kyc.owner_id_type || "citizenship", owner_id_number: "",
        })
        setDocs(Array.isArray(kyc.documents) ? kyc.documents.map((d: any) => ({ type: d.type, path: d.path, name: d.name })) : [])
      } else if (merchant.kyc_status && merchant.kyc_status !== "not_submitted") setStatus(merchant.kyc_status)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [merchant])

  const pick = (type: string) => { pendingType.current = type; fileRef.current?.click() }

  const upload = async (file: File) => {
    const type = pendingType.current
    if (!merchant || !type) return
    if (!TYPES[file.type]) return toast.error("Upload a PNG, JPG, WebP or PDF.")
    if (file.size > MAX) return toast.error("Files must be 8 MB or smaller.")
    setUploading(type)
    const path = `${merchant.id}/${crypto.randomUUID()}.${TYPES[file.type]}`
    const { error } = await supabase.storage.from("kyc-documents").upload(path, file, { contentType: file.type, upsert: false })
    setUploading(null)
    if (error) return toast.error("Upload failed. Try again.")
    setDocs((d) => [...d.filter((x) => x.type !== type || type === "other"), { type, path, name: file.name.slice(0, 120) }])
  }

  const save = async (submit: boolean) => {
    setSaving(submit ? "submit" : "draft")
    const res = await fetch("/api/kyc", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, owner_id_number: form.owner_id_number || undefined, documents: docs, submit }) })
    const data = await res.json().catch(() => ({}))
    setSaving(null)
    if (!res.ok) return toast.error(data.error || "Couldn't save.")
    setStatus(data.status)
    if (submit) { toast.success("Submitted! We'll review it, usually within one working day."); refreshMerchant() }
    else toast.success("Draft saved.")
  }

  if (loading || !merchant) return <div className="space-y-6">{!embedded && <PageHeaderSkeleton />}<Bone className="h-[520px] w-full rounded-[24px]" /></div>

  const set = (k: keyof typeof EMPTY, v: string) => setForm((f) => ({ ...f, [k]: v }))
  const field = "w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-[13px] transition focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:opacity-60"
  const label = "mb-1.5 block text-[12px] font-semibold text-slate-700"
  const banner = {
    approved: { icon: CheckCircle2, cls: "border-emerald-200 bg-emerald-50 text-emerald-800", title: "Your business is verified", text: "Automatic QR payments with bank confirmation are unlocked." },
    pending: { icon: Clock, cls: "border-amber-200 bg-amber-50 text-amber-800", title: "Under review", text: "We usually review within one working day. You'll get a notification and an email." },
    rejected: { icon: AlertTriangle, cls: "border-rose-200 bg-rose-50 text-rose-800", title: "Verification not approved", text: info.rejection_reason || "" },
    resubmit: { icon: AlertTriangle, cls: "border-orange-200 bg-orange-50 text-orange-800", title: "Changes requested", text: info.rejection_reason || "" },
  }[status as "approved"]

  return (
    <div className="space-y-6 pb-16">
      <div>
        {!embedded && <h1 className="flex items-center gap-2 text-[28px] font-bold tracking-tight text-slate-900"><ShieldCheck className="h-7 w-7 text-[#6366F1]" /> Business verification</h1>}
        <p className="mt-1 text-[14px] text-slate-500">Payment providers require us to verify a business before it can accept automatic QR payments. You can use the inbox, Torcia AI and your own payment QR while we review.</p>
      </div>

      {banner && (
        <div className={cn("flex items-start gap-3 rounded-2xl border px-5 py-4", banner.cls)}>
          <banner.icon className="mt-0.5 h-5 w-5 shrink-0" />
          <div><p className="text-[14px] font-bold">{banner.title}</p>{banner.text && <p className="mt-0.5 text-[13px]">{banner.text}</p>}</div>
        </div>
      )}

      <fieldset disabled={!canEdit} className="space-y-6">
        <section className="rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <h2 className="mb-4 flex items-center gap-2 text-[15px] font-bold text-slate-900"><Building2 className="h-4 w-4 text-[#6366F1]" /> Business details</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block sm:col-span-2"><span className={label}>Registered business name</span><input value={form.legal_name} onChange={(e) => set("legal_name", e.target.value)} maxLength={160} className={field} /></label>
            <label className="block"><span className={label}>Business type</span>
              <select value={form.business_type} onChange={(e) => set("business_type", e.target.value)} className={field}>
                <option value="sole_proprietorship">Sole proprietorship</option><option value="partnership">Partnership</option><option value="private_limited">Private limited</option>
                <option value="public_limited">Public limited</option><option value="ngo">NGO / INGO</option><option value="other">Other</option>
              </select>
            </label>
            <label className="block"><span className={label}>Registration number</span><input value={form.registration_number} onChange={(e) => set("registration_number", e.target.value)} maxLength={60} className={field} /></label>
            <label className="block"><span className={label}>PAN / VAT number (9 digits)</span><input inputMode="numeric" value={form.pan_vat_number} onChange={(e) => set("pan_vat_number", e.target.value.replace(/\D/g, "").slice(0, 9))} className={field} /></label>
            <label className="block sm:col-span-2"><span className={label}>Registered address</span><input value={form.registered_address} onChange={(e) => set("registered_address", e.target.value)} maxLength={300} placeholder="Ward, municipality, district" className={field} /></label>
          </div>
        </section>

        <section className="rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <h2 className="mb-4 flex items-center gap-2 text-[15px] font-bold text-slate-900"><UserRound className="h-4 w-4 text-[#6366F1]" /> Owner</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className={label}>Full name (as on ID)</span><input value={form.owner_full_name} onChange={(e) => set("owner_full_name", e.target.value)} maxLength={120} className={field} /></label>
            <label className="block"><span className={label}>Mobile number</span><input inputMode="tel" value={form.owner_phone} onChange={(e) => set("owner_phone", e.target.value.replace(/[^\d+]/g, "").slice(0, 14))} placeholder="98XXXXXXXX" className={field} /></label>
            <label className="block"><span className={label}>ID type</span>
              <select value={form.owner_id_type} onChange={(e) => set("owner_id_type", e.target.value)} className={field}>
                <option value="citizenship">Citizenship</option><option value="national_id">National ID</option><option value="passport">Passport</option><option value="driving_license">Driving licence</option>
              </select>
            </label>
            <label className="block"><span className={label}>ID number {info.owner_id_last4 && <span className="font-normal text-slate-400">(saved: ····{info.owner_id_last4}; leave empty to keep)</span>}</span>
              <input value={form.owner_id_number} onChange={(e) => set("owner_id_number", e.target.value.slice(0, 40))} autoComplete="off" className={field} />
            </label>
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500"><Lock className="h-3.5 w-3.5 text-emerald-500" /> ID numbers are encrypted. Only Torcia's verification team can see documents, through expiring links.</p>
        </section>

        <section className="rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <h2 className="mb-1 flex items-center gap-2 text-[15px] font-bold text-slate-900"><FileText className="h-4 w-4 text-[#6366F1]" /> Documents</h2>
          <p className="mb-4 text-[12px] text-slate-500">Clear photos or PDFs, up to 8 MB each.</p>
          <div className="space-y-2.5">
            {DOCS.map((t) => {
              const have = docs.filter((d) => d.type === t.type)
              return (
                <div key={t.type} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 p-3.5">
                  <span className={cn("flex h-9 w-9 items-center justify-center rounded-xl", have.length ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-400")}>{have.length ? <CheckCircle2 className="h-4 w-4" /> : <FileText className="h-4 w-4" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-slate-800">{t.label}{t.required && <span className="text-rose-500"> *</span>}</span>
                    <span className="block truncate text-[11px] text-slate-500">{have.length ? have.map((h) => h.name).join(", ") : t.hint}</span>
                  </span>
                  {canEdit && have.length > 0 && t.type !== "other" && <button type="button" onClick={() => setDocs((d) => d.filter((x) => x.type !== t.type))} aria-label="Remove" className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-500"><X className="h-4 w-4" /></button>}
                  {canEdit && (
                    <button type="button" onClick={() => pick(t.type)} disabled={uploading === t.type}
                      className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-[12px] font-bold text-slate-700 hover:bg-slate-50">
                      {uploading === t.type ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} {have.length && t.type !== "other" ? "Replace" : "Upload"}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = "" }} />
        </section>
      </fieldset>

      {canEdit ? (
        <div className="flex flex-wrap justify-end gap-3">
          <button onClick={() => save(false)} disabled={!!saving} className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-[13px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {saving === "draft" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save draft"}
          </button>
          <button onClick={() => save(true)} disabled={!!saving} className="flex items-center gap-2 rounded-xl bg-[#6366F1] px-5 py-2.5 text-[13px] font-bold text-white shadow-md shadow-indigo-500/20 hover:bg-indigo-600 disabled:opacity-50">
            {saving === "submit" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Submit for verification
          </button>
        </div>
      ) : role !== "admin" ? <p className="text-center text-[12px] text-slate-500">Only the store owner or an admin can submit verification.</p> : null}
    </div>
  )
}
