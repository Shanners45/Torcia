"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { categoryLabel, merchantTypes, primaryCategory, sellsProducts, sellsServices } from "@/lib/business"
import { AssistantFields } from "@/components/dashboard/assistant-fields"
import Link from "next/link"
import { Bot, Loader2, Save, Globe, Eye, Zap, Power } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { PageHeaderSkeleton, Bone } from "@/components/dashboard/skeletons"
import { cn } from "@/lib/utils"
import { parseStoreProfile, serializeStoreProfile, type StoreProfile } from "@/lib/store-settings"


export default function TorciaAIPage() {
  const supabase = useMemo(() => createClient(), [])
  const { merchant, tier, role } = useMerchant()
  const [profile, setProfile] = useState<StoreProfile | null>(null)
  const [initial, setInitial] = useState("")
  const [otherCategory, setOtherCategory] = useState("")
  const [settingsId, setSettingsId] = useState<string | null>(null)
  const [aiEnabled, setAiEnabled] = useState(true)
  const [saving, setSaving] = useState(false)

  const canEdit = role === "admin"
  const isServices = sellsServices(merchantTypes(merchant)) && !sellsProducts(merchantTypes(merchant))
  const category = primaryCategory(merchantTypes(merchant))
  const [ready, setReady] = useState<{ channel: boolean; payment: boolean; products: number } | null>(null)
  useEffect(() => {
    if (!merchant) return
    Promise.all([
      supabase.from("integrations").select("platform, is_active").eq("merchant_id", merchant.id),
      supabase.from("payment_credentials").select("is_active, is_connected").eq("merchant_id", merchant.id),
      supabase.from("products").select("id", { count: "exact", head: true }).eq("merchant_id", merchant.id).eq("in_stock", true),
    ]).then(([i, p, pr]) => setReady({
      channel: (i.data || []).some((x: any) => x.is_active !== false),
      payment: (p.data || []).some((x: any) => x.is_active && x.is_connected),
      products: pr.count || 0,
    }))
  }, [merchant, supabase])

  const load = useCallback(async () => {
    if (!merchant) return
    const { data, error } = await supabase.from("merchant_settings").select("id, ai_system_prompt, ai_enabled").eq("merchant_id", merchant.id).maybeSingle()
    if (error) toast.error("Couldn't load AI settings.")
    const p = parseStoreProfile(data?.ai_system_prompt)
    setOtherCategory("")
    setProfile(p)
    setInitial(JSON.stringify({ p, other: "" }))
    setSettingsId(data?.id || null)
    setAiEnabled(data?.ai_enabled !== false)
  }, [merchant, supabase])

  useEffect(() => { load() }, [load])

  const dirty = profile ? JSON.stringify({ p: profile, other: otherCategory }) !== initial : false
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  const set = <K extends keyof StoreProfile>(k: K, v: StoreProfile[K]) => setProfile((p) => (p ? { ...p, [k]: v } : p))

  const save = async () => {
    if (!profile || !merchant) return
    setSaving(true)
    // Re-read the latest automations so saving here never overwrites changes made on the Automations page.
    const { data: latest } = await supabase.from("merchant_settings").select("ai_system_prompt").eq("merchant_id", merchant.id).maybeSingle()
    // Only this page's fields change; automations, payment QR and onboarding choices are kept as stored.
    const latestProfile = parseStoreProfile(latest?.ai_system_prompt)
    const toSave: StoreProfile = {
      ...latestProfile,
      businessCategory: categoryLabel(category),
      about: profile.about, location: profile.location, sizeGuide: profile.sizeGuide, checkInOut: profile.checkInOut, amenities: profile.amenities,
      days: profile.days, hours: profile.hours, delivery: profile.delivery, deliveryTime: profile.deliveryTime,
      payments: profile.payments, codEnabled: profile.codEnabled, returnPolicy: profile.returnPolicy, extra: profile.extra,
      services: profile.services, fees: profile.fees, bookingProcess: profile.bookingProcess,
    }
    const payload = { ai_system_prompt: serializeStoreProfile(toSave), updated_at: new Date().toISOString() }
    const { data, error } = settingsId
      ? await supabase.from("merchant_settings").update(payload).eq("id", settingsId).select("id").maybeSingle()
      : await supabase.from("merchant_settings").insert({ merchant_id: merchant.id, ...payload }).select("id").maybeSingle()
    setSaving(false)
    if (error || !data) return toast.error(error?.message?.includes("security") || error?.message?.includes("permission") ? "Only the store admin can change AI settings." : "Couldn't save. Please try again.")
    setSettingsId(data.id)
    setInitial(JSON.stringify({ p: profile, other: otherCategory }))
    toast.success("Saved. Torcia AI uses these details from the next message.")
  }

  if (!profile || !merchant) {
    return <div className="mx-auto max-w-5xl space-y-6"><PageHeaderSkeleton /><Bone className="h-[520px] w-full rounded-[24px]" /></div>
  }

  const field = "w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-[14px] text-slate-800 transition focus:border-[#6366F1] focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-50 disabled:opacity-60"
  const label = "mb-2 flex items-center gap-2 text-[13px] font-bold text-slate-700"

  return (
    <div className="mx-auto max-w-5xl pb-16">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-[28px] font-bold tracking-tight text-slate-900">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/torcia-icon.png" alt="" className="h-8 w-8 object-contain" /> Torcia AI
          </h1>
          <p className="mt-1 text-[14px] text-slate-500">Tell the AI about your store. It answers customers, takes orders and sends payment QRs using these details.</p>
        </div>
        {canEdit && (
          <button onClick={save} disabled={saving || !dirty}
            className="flex items-center gap-2 rounded-2xl bg-[#6366F1] px-5 py-3 text-[14px] font-bold text-white shadow-md shadow-indigo-500/20 transition hover:bg-indigo-600 disabled:opacity-50">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {dirty ? "Save changes" : "Saved"}
          </button>
        )}
      </div>

      <div className={cn("mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-4", aiEnabled ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50")}>
        <p className={cn("flex items-center gap-2 text-[13px] font-semibold", aiEnabled ? "text-emerald-800" : "text-amber-800")}>
          <Power className="h-4 w-4" /> {aiEnabled ? "Torcia AI is replying to customers." : "Torcia AI is switched off. New messages go to your inbox for a person to answer."}
        </p>
        <Link href="/dashboard/automations" className="flex items-center gap-1 text-[12px] font-bold text-[#6366F1] hover:underline"><Zap className="h-3.5 w-3.5" /> Automations</Link>
      </div>

      {ready && (() => {
        const kyc = merchant.kyc_status as string | undefined
        const items = [
          { ok: !kyc || kyc === "approved", label: "Business verified", href: "/dashboard/settings?tab=verification", fix: kyc === "pending" ? "Under review" : "Verify" },
          { ok: ready.channel, label: "A channel connected (WhatsApp, Instagram or Messenger)", href: "/dashboard/inbox", fix: "Connect" },
          isServices
            ? { ok: profile.services.trim().length >= 20, label: "Services described below", href: "#services", fix: "Add" }
            : { ok: ready.products > 0, label: `Products available (${ready.products})`, href: "/dashboard/products/new", fix: "Add product" },
          ...(isServices ? [] : [{ ok: ready.payment, label: "Payment account collecting (NepalPay or Fonepay)", href: "/dashboard/payment-setup", fix: "Set up" }]),
          { ok: aiEnabled, label: "Torcia AI switched on", href: "/dashboard/automations", fix: "Turn on" },
        ]
        const done = items.filter((i) => i.ok).length
        return (
          <div className="mb-6 rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-slate-900">Ready to go live</h2>
              <span className={cn("text-[12px] font-bold", done === items.length ? "text-emerald-600" : "text-amber-600")}>{done}/{items.length} done</span>
            </div>
            <ul className="space-y-2">
              {items.map((i) => (
                <li key={i.label} className="flex items-center justify-between gap-3 text-[13px]">
                  <span className={cn("flex items-center gap-2", i.ok ? "text-slate-400" : "text-slate-700")}>
                    <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold", i.ok ? "bg-emerald-100 text-emerald-600" : "bg-slate-100 text-slate-400")}>{i.ok ? "✓" : "•"}</span>{i.label}
                  </span>
                  {!i.ok && <Link href={i.href} className="shrink-0 rounded-lg bg-[#F3E8FF] px-2.5 py-1 text-[12px] font-bold text-[#6366F1] hover:bg-indigo-100">{i.fix}</Link>}
                </li>
              ))}
            </ul>
          </div>
        )
      })()}

      <fieldset disabled={!canEdit} className="space-y-6">
        <div className="overflow-hidden rounded-[24px] border border-slate-100 bg-white shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <div className="flex items-center gap-4 border-b border-slate-100 bg-gradient-to-r from-indigo-50/50 to-violet-50/50 p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#6366F1] shadow-sm"><Bot className="h-6 w-6 text-white" /></div>
            <div><h2 className="text-[16px] font-bold text-slate-900">{isServices ? "Business profile" : "Store profile"}</h2><p className="text-[13px] text-slate-500">{isServices ? "The AI answers clients and collects bookings using these details." : "The more accurate this is, the better the AI's answers."}</p></div>
          </div>
          <div className="space-y-5 p-6">
            <p className="text-[12px] text-slate-500">Category: <b className="text-slate-700">{categoryLabel(category)}</b> · change it in <Link href="/dashboard/settings" className="font-semibold text-[#6366F1]">Account settings</Link>.</p>
            <div id="services" className="scroll-mt-24"><AssistantFields category={category} profile={profile} set={set} disabled={!canEdit} /></div>
            <p className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500"><Globe className="h-3.5 w-3.5 text-indigo-500" /> The AI reads your <Link href="/dashboard/products" className="font-semibold text-[#6366F1]">Products</Link> for prices and stock automatically.</p>
          </div>
        </div>

        {tier?.vision_ai_enabled && (
          <div className="flex items-center gap-4 rounded-[24px] border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 p-6">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-100"><Eye className="h-6 w-6 text-amber-500" /></div>
            <div>
              <h3 className="text-[15px] font-bold text-slate-900">Vision AI is on</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-600">Customers can send photos and the AI matches them to your catalog. Payment screenshots are flagged for you to check, never auto-accepted.</p>
            </div>
          </div>
        )}
      </fieldset>
      {!canEdit && <p className="mt-4 text-center text-[12px] text-slate-500">Only the store admin can change these settings.</p>}
    </div>
  )
}
