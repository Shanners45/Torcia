"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Zap, Bot, Clock, Truck, UserRound, MessageSquareOff, Loader2, Save, CheckCircle2, BellRing, ShieldCheck, X, Lock } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { PageHeaderSkeleton, ListSkeleton } from "@/components/dashboard/skeletons"
import { cn } from "@/lib/utils"
import { parseStoreProfile, serializeStoreProfile, type Automations } from "@/lib/store-settings"

function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50", on ? "bg-emerald-500" : "bg-slate-300")}>
      <span className={cn("absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform", on && "translate-x-5")} />
    </button>
  )
}

export default function AutomationsPage() {
  const supabase = useMemo(() => createClient(), [])
  const { merchant, role } = useMerchant()
  const [loaded, setLoaded] = useState(false)
  const [settingsId, setSettingsId] = useState<string | null>(null)
  const [aiEnabled, setAiEnabled] = useState(true)
  const [auto, setAuto] = useState<Automations | null>(null)
  const [initial, setInitial] = useState("")
  const [keyword, setKeyword] = useState("")
  const [saving, setSaving] = useState(false)

  const canEdit = role === "admin"

  const load = useCallback(async () => {
    if (!merchant) return
    const { data, error } = await supabase.from("merchant_settings").select("id, ai_enabled, ai_system_prompt").eq("merchant_id", merchant.id).maybeSingle()
    if (error) toast.error("Couldn't load automations.")
    const a = parseStoreProfile(data?.ai_system_prompt).automations
    setSettingsId(data?.id || null)
    setAiEnabled(data?.ai_enabled !== false)
    setAuto(a)
    setInitial(JSON.stringify({ a, ai: data?.ai_enabled !== false }))
    setLoaded(true)
  }, [merchant, supabase])

  useEffect(() => { load() }, [load])

  const dirty = auto ? JSON.stringify({ a: auto, ai: aiEnabled }) !== initial : false
  const patch = (p: Partial<Automations>) => setAuto((a) => (a ? { ...a, ...p } : a))

  const addKeyword = () => {
    const k = keyword.trim().toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").slice(0, 30)
    if (!k || !auto) return
    if (!auto.handoffKeywords.includes(k)) patch({ handoffKeywords: [...auto.handoffKeywords, k].slice(0, 30) })
    setKeyword("")
  }

  const save = async () => {
    if (!auto || !merchant) return
    setSaving(true)
    // Merge into the latest store profile so this never overwrites changes made on the Torcia AI page.
    const { data: latest } = await supabase.from("merchant_settings").select("ai_system_prompt").eq("merchant_id", merchant.id).maybeSingle()
    const profile = { ...parseStoreProfile(latest?.ai_system_prompt), automations: auto }
    const payload = { ai_enabled: aiEnabled, ai_system_prompt: serializeStoreProfile(profile), updated_at: new Date().toISOString() }
    const { data, error } = settingsId
      ? await supabase.from("merchant_settings").update(payload).eq("id", settingsId).select("id").maybeSingle()
      : await supabase.from("merchant_settings").insert({ merchant_id: merchant.id, ...payload }).select("id").maybeSingle()
    setSaving(false)
    if (error || !data) return toast.error("Couldn't save automations. Only the store admin can change them.")
    setSettingsId(data.id)
    setInitial(JSON.stringify({ a: auto, ai: aiEnabled }))
    toast.success("Automations saved and active.")
  }

  if (!loaded || !auto || !merchant) return <div className="mx-auto max-w-4xl space-y-6"><PageHeaderSkeleton /><ListSkeleton rows={5} withImage={false} /></div>

  const card = "rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)]"

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-[28px] font-bold tracking-tight text-slate-900"><Zap className="h-7 w-7 text-[#6366F1]" /> Automations</h1>
          <p className="mt-1 text-[14px] text-slate-500">Decide what Torcia does on its own and when it hands customers to your team.</p>
        </div>
        {canEdit && (
          <button onClick={save} disabled={saving || !dirty}
            className="flex items-center gap-2 rounded-2xl bg-[#6366F1] px-5 py-3 text-[14px] font-bold text-white shadow-md shadow-indigo-500/20 transition hover:bg-indigo-600 disabled:opacity-50">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {dirty ? "Save changes" : "Saved"}
          </button>
        )}
      </div>

      <fieldset disabled={!canEdit} className="space-y-6">
        {/* AI master switch */}
        <div className={cn(card, "flex items-start gap-4")}>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-50"><Bot className="h-5 w-5 text-[#6366F1]" /></div>
          <div className="flex-1">
            <h2 className="text-[15px] font-bold text-slate-900">Torcia AI auto-replies</h2>
            <p className="mt-0.5 text-[13px] text-slate-500">Answer questions, take orders and send payment QRs automatically. When off, every new message waits in “Needs attention”.</p>
            {!aiEnabled && (
              <label className="mt-4 block">
                <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Auto-reply while the AI is off <span className="font-normal text-slate-400">(sent at most once every 12 hours per chat; leave empty for none)</span></span>
                <textarea value={auto.awayMessage} onChange={(e) => patch({ awayMessage: e.target.value })} maxLength={1000} rows={3}
                  className="w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100" />
              </label>
            )}
          </div>
          <Toggle on={aiEnabled} onChange={setAiEnabled} label="Torcia AI auto-replies" />
        </div>

        {/* Handoff keywords */}
        <div className={cn(card, "flex items-start gap-4")}>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-50"><UserRound className="h-5 w-5 text-rose-500" /></div>
          <div className="flex-1">
            <h2 className="text-[15px] font-bold text-slate-900">Hand over to a person</h2>
            <p className="mt-0.5 text-[13px] text-slate-500">If a customer uses one of these words, the AI stops and the chat moves to “Needs attention”. The AI also hands over on its own when it can't help.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {auto.handoffKeywords.map((k) => (
                <span key={k} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-[12px] font-semibold text-slate-700">
                  {k}
                  {canEdit && <button type="button" onClick={() => patch({ handoffKeywords: auto.handoffKeywords.filter((x) => x !== k) })} aria-label={`Remove ${k}`} className="text-slate-400 hover:text-rose-500"><X className="h-3 w-3" /></button>}
                </span>
              ))}
              {canEdit && (
                <form onSubmit={(e) => { e.preventDefault(); addKeyword() }} className="flex items-center gap-1">
                  <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Add a word" maxLength={30}
                    className="w-32 rounded-full border border-dashed border-slate-300 bg-white px-3 py-1 text-[12px] focus:border-indigo-300 focus:outline-none" />
                </form>
              )}
            </div>
          </div>
        </div>

        {/* Payment reminder */}
        <div className={cn(card, "flex items-start gap-4")}>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50"><Clock className="h-5 w-5 text-amber-500" /></div>
          <div className="flex-1">
            <h2 className="text-[15px] font-bold text-slate-900">Unpaid order reminder</h2>
            <p className="mt-0.5 text-[13px] text-slate-500">If a customer doesn't pay their QR, send one friendly reminder about an hour later offering a fresh QR. Never sent twice.</p>
          </div>
          <Toggle on={auto.paymentReminder} onChange={(v) => patch({ paymentReminder: v })} label="Unpaid order reminder" />
        </div>

        {/* Order updates */}
        <div className={cn(card, "flex items-start gap-4")}>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-sky-50"><Truck className="h-5 w-5 text-sky-500" /></div>
          <div className="flex-1">
            <h2 className="text-[15px] font-bold text-slate-900">Order status messages</h2>
            <p className="mt-0.5 text-[13px] text-slate-500">When you move an order to packing, shipped (with tracking) or delivered, message the customer on WhatsApp. You can still untick it for a single order.</p>
          </div>
          <Toggle on={auto.orderUpdates} onChange={(v) => patch({ orderUpdates: v })} label="Order status messages" />
        </div>
      </fieldset>

      {/* Always on */}
      <div className={card}>
        <h2 className="mb-3 flex items-center gap-2 text-[15px] font-bold text-slate-900"><Lock className="h-4 w-4 text-slate-400" /> Always on</h2>
        <ul className="space-y-3 text-[13px] text-slate-600">
          <li className="flex gap-3"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /> <span><b>Payment confirmation</b>: when the bank confirms a QR payment, the customer gets a receipt message and the order moves to Paid.</span></li>
          <li className="flex gap-3"><BellRing className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" /> <span><b>QR expiry notice</b>: an unpaid QR expires after 5 minutes and the customer is told how to get a new one.</span></li>
          <li className="flex gap-3"><MessageSquareOff className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" /> <span><b>Opt-out</b>: a customer who replies “STOP” is removed from broadcasts automatically.</span></li>
          <li className="flex gap-3"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" /> <span><b>Payment safety</b>: screenshots and unclear bank matches are flagged for you; nothing is marked paid without the bank.</span></li>
        </ul>
      </div>
      {!canEdit && <p className="text-center text-[12px] text-slate-500">Only the store admin can change automations.</p>}
    </div>
  )
}
