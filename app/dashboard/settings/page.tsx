"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import { BUSINESS_TYPES, merchantTypes, primaryCategory, supportsLocalQr } from "@/lib/business"
import { COUNTRY_LOCALE, CURRENCIES, TIMEZONES, storeLocale } from "@/lib/locale"
import Link from "next/link"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { Save, Loader2, Building2, CreditCard, ChevronRight, ShieldCheck, Copy, Fingerprint, CalendarDays, Tags } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"
import { KycForm } from "@/components/dashboard/kyc-form"
import { cn, formatDate } from "@/lib/utils"
import { Badge, DetailGrid, IdentityRow, PageHeader, Panel, Section, Tabs, btn } from "@/components/dashboard/kit"
import { Bone } from "@/components/dashboard/skeletons"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE_RE = /^\+?[0-9\s-]{7,15}$/

const TABS = [
  { key: "business", label: "Business details" },
  { key: "verification", label: "Verification" },
] as const

export default function SettingsPage() {
  return <Suspense fallback={null}><Settings /></Suspense>
}

function Settings() {
  const params = useSearchParams()
  const tab = (TABS.find((t) => t.key === params.get("tab"))?.key || "business") as (typeof TABS)[number]["key"]
  const supabase = useMemo(() => createClient(), [])
  const { merchant, tier, role, refreshMerchant } = useMerchant()
  const router = useRouter()
  // Sign-in security moved to Your account (it belongs to the person, not the store).
  useEffect(() => { if (params.get("tab") === "security") router.replace("/dashboard/account?tab=security") }, [params, router])
  const [saving, setSaving] = useState(false)
  const [businessName, setBusinessName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [types, setTypes] = useState<string[]>(["physical"])
  const [loc, setLoc] = useState({ country: "Nepal", currency: "NPR", timezone: "Asia/Kathmandu" })

  useEffect(() => {
    if (merchant) {
      setBusinessName(merchant.business_name || "")
      setEmail(merchant.email || "")
      setPhone(merchant.phone || "")
      setTypes(merchantTypes(merchant))
      const l = storeLocale(merchant)
      setLoc({ country: l.country, currency: l.currency, timezone: l.timezone })
    }
  }, [merchant])

  const savedLoc = merchant ? storeLocale(merchant) : null
  const locDirty = !!savedLoc && (loc.country !== savedLoc.country || loc.currency !== savedLoc.currency || loc.timezone !== savedLoc.timezone)
  const dirty = !!merchant && (locDirty || businessName !== (merchant.business_name || "") || email !== (merchant.email || "") || phone !== (merchant.phone || "") || types.slice().sort().join() !== merchantTypes(merchant).slice().sort().join())

  const handleSave = async () => {
    if (!merchant) return
    if (businessName.trim().length < 2) return toast.error("Business name is too short.")
    if (email && !EMAIL_RE.test(email.trim())) return toast.error("Enter a valid email address.")
    if (phone && !PHONE_RE.test(phone.trim())) return toast.error("Enter a valid phone number.")
    setSaving(true)
    const { error } = await supabase.from("merchants").update({
      business_name: businessName.trim(),
      email: email.trim() || null,
      phone: phone.trim() || null,
      store_category: primaryCategory(types),
      ...("business_types" in merchant ? { business_types: types } : {}),
      country: loc.country,
      currency: loc.currency,
      ...("timezone" in merchant ? { timezone: loc.timezone } : {}),
      updated_at: new Date().toISOString(),
    }).eq("id", merchant.id)
    setSaving(false)
    if (error) return toast.error("Couldn't save your details. Please try again.")
    toast.success("Business details saved")
    refreshMerchant()
  }

  if (!merchant) {
    return <div className="mx-auto max-w-4xl space-y-6"><Bone className="h-8 w-40" /><Bone className="h-64 w-full rounded-2xl" /></div>
  }

  const canEdit = role === "admin"
  const input = "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[13px] outline-none transition focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50 disabled:bg-slate-50 disabled:opacity-70"
  const kyc = merchant.kyc_status as string | undefined
  const category = BUSINESS_TYPES.find((b) => b.id === primaryCategory(merchantTypes(merchant)))?.label || "Other"
  const copyId = () => { navigator.clipboard?.writeText(merchant.id); toast.success("Store ID copied") }

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      <PageHeader title="Store settings" description={<>This store's details and verification. Your name, photo and password are in <Link href="/dashboard/account" className="font-medium text-[#6366F1] hover:underline">Your account</Link>.</>} />

      <Tabs value={tab} onChange={(t) => router.replace(`/dashboard/settings${t === "business" ? "" : `?tab=${t}`}`)}
        options={TABS.map((t) => ({
          value: t.key,
          label: <span className="inline-flex items-center gap-2">{t.label}
            {t.key === "verification" && kyc === "approved" && <Badge dot tone="green">Verified</Badge>}
            {t.key === "verification" && kyc && kyc !== "approved" && <span className={cn("h-2 w-2 rounded-full", kyc === "pending" ? "bg-amber-400" : "bg-rose-500")} />}
          </span>,
        }))} />

      {tab === "verification" && <KycForm embedded />}

      {tab === "business" && (
        <div className="space-y-8">
          <IdentityRow
            media={<span className="text-[18px] font-bold text-[#6366F1]">{(merchant.business_name || "?").trim().slice(0, 2).toUpperCase()}</span>}
            title={merchant.business_name || "Your store"}
            subtitle="Shown to customers in chat, receipts and invoices."
            action={kyc === "approved" ? <Badge dot tone="green">Verified business</Badge> : kyc === "pending" ? <Badge dot tone="amber">Verification in review</Badge>
              : <Link href="/dashboard/settings?tab=verification" className={btn.secondary}><ShieldCheck className="h-4 w-4" /> Verify business</Link>} />

          <Section title="Details">
            <DetailGrid items={[
              { icon: Building2, label: "Business name", value: <span className="truncate">{merchant.business_name || "—"}</span> },
              { icon: Tags, label: "Category", value: category },
              { icon: Fingerprint, label: "Store ID", value: (
                <button onClick={copyId} title="Copy" className="inline-flex max-w-full items-center gap-2 truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[12px] font-medium text-slate-700 hover:bg-slate-100">
                  <span className="truncate">{merchant.id}</span><Copy className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </button>) },
              { icon: CalendarDays, label: "Created", value: merchant.created_at ? formatDate(merchant.created_at) : "—" },
              { icon: CreditCard, label: "Plan", value: <Link href="/dashboard/billing" className="inline-flex items-center gap-1 text-[#6366F1] hover:underline">{tier?.display_name || "Free"} <ChevronRight className="h-3.5 w-3.5" /></Link> },
              { icon: ShieldCheck, label: "Verification", value: kyc === "approved" ? <Badge dot tone="green">Verified</Badge> : kyc === "pending" ? <Badge dot tone="amber">In review</Badge> : kyc === "rejected" ? <Badge dot tone="rose">Needs changes</Badge> : <Badge dot tone="slate">Not started</Badge> },
            ]} />
          </Section>

          <Section title="Business details" description={canEdit ? "Contact details, business type and region." : "Only the store owner can edit these details."}>
            <Panel>
              <div className="space-y-5 p-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-[13px] text-slate-600">Business name
                    <input value={businessName} maxLength={100} disabled={!canEdit} onChange={(e) => setBusinessName(e.target.value)} className={`${input} mt-1.5`} />
                  </label>
                  <label className="block text-[13px] text-slate-600">Phone number
                    <input type="tel" value={phone} maxLength={20} disabled={!canEdit} onChange={(e) => setPhone(e.target.value)} placeholder="+977 98XXXXXXXX" className={`${input} mt-1.5`} />
                  </label>
                  <label className="block text-[13px] text-slate-600 sm:col-span-2">Email <span className="text-slate-400">(receipts and account notices go here)</span>
                    <input type="email" value={email} maxLength={120} disabled={!canEdit} onChange={(e) => setEmail(e.target.value)} className={`${input} mt-1.5`} />
                  </label>
                </div>
                <div className="text-[13px] text-slate-600">Business type
                  <div role="radiogroup" className="mt-1.5 grid gap-2 sm:grid-cols-3">
                    {BUSINESS_TYPES.map((b) => (
                      <button key={b.id} type="button" role="radio" aria-checked={primaryCategory(types) === b.id} disabled={!canEdit} onClick={() => setTypes([b.id])}
                        className={cn("rounded-xl border p-3 text-left transition disabled:opacity-60", primaryCategory(types) === b.id ? "border-indigo-300 bg-indigo-50/60 ring-4 ring-indigo-50" : "border-slate-200 hover:bg-slate-50")}>
                        <span className="block text-[13px] font-semibold text-slate-800">{b.label}</span><span className="block text-[11px] text-slate-500">{b.hint}</span>
                      </button>
                    ))}
                  </div>
                  <span className="mt-1.5 block text-[12px] text-slate-400">It changes which tools you see and the questions on the Torcia AI page.</span>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <label className="block text-[13px] text-slate-600">Country
                    <select value={loc.country} disabled={!canEdit} onChange={(e) => { const c = COUNTRY_LOCALE[e.target.value]; setLoc({ country: e.target.value, currency: c?.currency || loc.currency, timezone: c?.timezone || loc.timezone }) }} className={`${input} mt-1.5`}>
                      {Object.keys(COUNTRY_LOCALE).map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                  <label className="block text-[13px] text-slate-600">Currency
                    <select value={loc.currency} disabled={!canEdit} onChange={(e) => setLoc({ ...loc, currency: e.target.value })} className={`${input} mt-1.5`}>
                      {Array.from(new Set([...CURRENCIES, loc.currency])).map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                  <label className="block text-[13px] text-slate-600">Timezone
                    <select value={loc.timezone} disabled={!canEdit || !("timezone" in merchant)} onChange={(e) => setLoc({ ...loc, timezone: e.target.value })} className={`${input} mt-1.5`}>
                      {Array.from(new Set([...TIMEZONES, loc.timezone])).map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
                    </select>
                  </label>
                </div>
                <p className="-mt-2 text-[12px] text-slate-400">Prices, order times and Torcia AI replies use these. {!supportsLocalQr(loc.country) && savedLoc && supportsLocalQr(savedLoc.country) ? <b className="text-amber-600">Fonepay and NepalPay only work for stores in Nepal; after this change Torcia AI sends your own payment QR or other payment options instead.</b> : null}</p>
              </div>
              {canEdit && (
                <div className="flex items-center justify-end gap-3 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
                  {dirty && <span className="text-[12px] text-slate-500">You have unsaved changes</span>}
                  <button onClick={handleSave} disabled={saving || !dirty} className={btn.primary}>
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save changes
                  </button>
                </div>
              )}
            </Panel>
          </Section>
        </div>
      )}

    </div>
  )
}
