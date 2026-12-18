"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowLeft, ArrowRight, BedDouble, Briefcase, Check, KeyRound, Loader2, MessageSquare, Package, Shirt, Sparkles, Store, Wand2 } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { DEFAULT_PROFILE, parseStoreProfile, serializeStoreProfile, type StoreProfile } from "@/lib/store-settings"
import { BUSINESS_TYPES, COUNTRIES, categoryLabel, primaryCategory } from "@/lib/business"
import { feePct, formatPct } from "@/lib/fees"
import { AssistantFields, assistantReady } from "@/components/dashboard/assistant-fields"
import { cn } from "@/lib/utils"

type Step = 1 | 2 | 3 | 4
const STEPS = ["Your details", "Category", "AI assistant", "Plan"]
const ICONS: Record<string, React.ElementType> = { clothing: Shirt, digital: KeyRound, consultancy: Briefcase, hospitality: BedDouble, other: Sparkles }
const field = "w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[14px] focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100"

export default function OnboardingPage() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const [booting, setBooting] = useState(true)
  const [adding, setAdding] = useState(false)
  const [step, setStep] = useState<Step>(1)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState("")

  // Step 1
  const [fullName, setFullName] = useState("")
  const [businessName, setBusinessName] = useState("")
  const [country, setCountry] = useState("Nepal")
  const [phone, setPhone] = useState("")
  // Step 2
  const [category, setCategory] = useState<string>("")
  // Created at the end of step 2
  const [merchantId, setMerchantId] = useState<string | null>(null)
  // Step 3
  const [profile, setProfile] = useState<StoreProfile>({ ...DEFAULT_PROFILE })
  const set = <K extends keyof StoreProfile>(k: K, v: StoreProfile[K]) => setProfile((p) => ({ ...p, [k]: v }))
  // Step 4
  const [tiers, setTiers] = useState<any[]>([])

  // Resume: a store created earlier but not finished continues at the AI step.
  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.replace("/auth/login?next=/onboarding"); return }
      setFullName(String(user.user_metadata?.full_name || user.user_metadata?.name || ""))
      // "?new=1" adds another store to an existing login, so nothing is resumed.
      const addingStore = new URLSearchParams(window.location.search).get("new") === "1"
      setAdding(addingStore)
      if (!addingStore) {
        const { data: mine } = await supabase.from("merchants").select("*").eq("user_id", user.id).order("created_at", { ascending: false })
        const unfinished = (mine || []).find((m: any) => "onboarding_completed_at" in m && !m.onboarding_completed_at)
        if (!unfinished && (mine || []).length) { router.replace("/dashboard"); return }
        const m = unfinished
        if (m) {
          setMerchantId(m.id)
          setBusinessName(m.business_name || "")
          setCategory(primaryCategory(m.business_types?.length ? m.business_types : [m.store_category || "other"]))
          const { data: s } = await supabase.from("merchant_settings").select("ai_system_prompt").eq("merchant_id", m.id).maybeSingle()
          setProfile(parseStoreProfile(s?.ai_system_prompt))
          setStep(3)
        }
      }
      setBooting(false)
    })()
  }, [supabase, router])

  useEffect(() => {
    if (step !== 4 || tiers.length) return
    supabase.from("subscription_tiers").select("*").order("price_npr").then(({ data }) => setTiers(data || []))
  }, [step, tiers.length, supabase])

  const phoneOk = phone.replace(/\D/g, "").length >= 7
  const detailsOk = fullName.trim().length >= 2 && businessName.trim().length >= 2 && phoneOk

  /** Creates the store once the category is chosen, so the AI step can save straight away. */
  const createStore = async () => {
    setBusy("create"); setError("")
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push("/auth/login"); return }
      supabase.auth.updateUser({ data: { full_name: fullName.trim().slice(0, 100) } }).then(() => {}, () => {})
      // The server creates the store (plan, verification and limits are never set by the browser),
      // checks the per-login store limit and makes it the active store.
      const res = await fetch("/api/stores", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessName: businessName.trim().slice(0, 100), country, phone: phone.trim(), category, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      })
      const created = await res.json().catch(() => ({}))
      if (!res.ok || !created.id) { setError(created.error || "Couldn't create your business. Please try again."); return }
      const merchant = { id: created.id as string }

      const start: StoreProfile = { ...DEFAULT_PROFILE, businessTypes: [category], businessCategory: categoryLabel(category), payments: ["QR payment"] }
      await supabase.from("merchant_settings").insert({ merchant_id: merchant.id, ai_system_prompt: serializeStoreProfile(start) })
      setMerchantId(merchant.id)
      setProfile(start)
      setStep(3)
    } catch (err: any) {
      setError("Couldn't create your business. Please try again.")
    } finally {
      setBusy(null)
    }
  }

  const saveAssistant = async (next: boolean) => {
    if (!merchantId) return
    setBusy("ai")
    const { data: latest } = await supabase.from("merchant_settings").select("id, ai_system_prompt").eq("merchant_id", merchantId).maybeSingle()
    const toSave = { ...parseStoreProfile(latest?.ai_system_prompt), ...profile, businessTypes: [category], businessCategory: categoryLabel(category) }
    const payload = { ai_system_prompt: serializeStoreProfile(toSave), updated_at: new Date().toISOString() }
    const { error: e } = latest?.id
      ? await supabase.from("merchant_settings").update(payload).eq("id", latest.id)
      : await supabase.from("merchant_settings").insert({ merchant_id: merchantId, ...payload })
    setBusy(null)
    if (e) return toast.error("Couldn't save. Please try again.")
    if (next) setStep(4)
  }

  const finish = useCallback(async () => {
    if (merchantId) await supabase.from("merchants").update({ onboarding_completed_at: new Date().toISOString() }).eq("id", merchantId)
  }, [merchantId, supabase])

  const choosePlan = async (t: any) => {
    setBusy(t.id)
    await finish()
    if (!(Number(t.price_npr) > 0)) { router.push("/dashboard"); router.refresh(); return }
    const res = await fetch("/api/billing/khalti", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "plan", tierId: t.id, months: 1 }) })
    const d = await res.json().catch(() => ({}))
    if (res.ok && d.paymentUrl) { window.location.href = d.paymentUrl; return }
    setBusy(null)
    toast.error(d.error || "Couldn't start the payment. You're on the Free plan for now; upgrade any time from Billing.")
  }

  if (booting) return <div className="flex min-h-screen items-center justify-center bg-[#f4f6f8]"><Loader2 className="h-6 w-6 animate-spin text-slate-300" /></div>

  const wide = step >= 3
  return (
    <div className="flex min-h-screen w-full justify-center bg-[#f4f6f8] px-4 py-10">
      <div className={cn("w-full", wide ? "max-w-5xl" : "max-w-2xl")}>
        {/* Progress */}
        <ol className="mb-6 flex items-center gap-2">
          {STEPS.map((label, i) => {
            const n = (i + 1) as Step
            return (
              <li key={label} className="flex flex-1 items-center gap-2">
                <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold", n < step ? "bg-emerald-500 text-white" : n === step ? "bg-[#6366F1] text-white" : "bg-white text-slate-400 ring-1 ring-slate-200")}>
                  {n < step ? <Check className="h-3.5 w-3.5" /> : n}
                </span>
                <span className={cn("hidden text-[12px] font-semibold sm:block", n === step ? "text-slate-900" : "text-slate-400")}>{label}</span>
                {i < STEPS.length - 1 && <span className={cn("h-px flex-1", n < step ? "bg-emerald-300" : "bg-slate-200")} />}
              </li>
            )
          })}
        </ol>

        <div className="rounded-[28px] border border-white bg-white p-7 shadow-[0_20px_60px_-20px_rgba(15,23,42,0.15)] sm:p-9">
          {adding && step === 1 && (
            <button type="button" onClick={() => router.push("/dashboard")} className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Back to dashboard</button>
          )}
          {error && <p className="mb-5 rounded-xl bg-rose-50 px-4 py-3 text-[13px] font-medium text-rose-600">{error}</p>}

          {step === 1 && (
            <form onSubmit={(e) => { e.preventDefault(); if (detailsOk) setStep(2) }} className="space-y-5">
              <Header icon={Store} title={adding ? "Add a store" : "Welcome to Torcia"} sub={adding ? "A new store gets its own channels, products, team and plan. You can switch between stores any time." : "Tell us who you are. This takes about two minutes."} />
              <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Your full name</span>
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2} maxLength={100} autoComplete="name" className={field} /></label>
              <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Company / business name</span>
                <input value={businessName} onChange={(e) => setBusinessName(e.target.value)} required minLength={2} maxLength={100} autoComplete="organization" placeholder="e.g. Acme Goods" className={field} /></label>
              <div className="grid gap-4 sm:grid-cols-[1fr_1.3fr]">
                <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Country</span>
                  <select value={country} onChange={(e) => setCountry(e.target.value)} className={field}>{COUNTRIES.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</select></label>
                <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Phone number</span>
                  <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+ -]/g, ""))} required maxLength={20} autoComplete="tel" placeholder={country === "Nepal" ? "+977 98XXXXXXXX" : "+1 555 123 4567"} className={field} /></label>
              </div>
              <button disabled={!detailsOk} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#6366F1] py-3 text-[14px] font-bold text-white hover:bg-indigo-600 disabled:opacity-50">Continue <ArrowRight className="h-4 w-4" /></button>
            </form>
          )}

          {step === 2 && (
            <>
              <Header icon={Package} title="What kind of business is it?" sub="Pick one. Torcia sets up the right tools and teaches the AI how your business works." />
              <div className="grid gap-3 sm:grid-cols-2">
                {BUSINESS_TYPES.map((t) => {
                  const Icon = ICONS[t.id] || Sparkles
                  const on = category === t.id
                  return (
                    <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => setCategory(t.id)}
                      className={cn("relative flex items-start gap-3 rounded-2xl border-2 p-4 text-left transition", on ? "border-indigo-500 bg-indigo-50/60" : "border-slate-200 hover:border-indigo-200")}>
                      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", on ? "bg-indigo-100 text-indigo-600" : "bg-slate-50 text-slate-400")}><Icon className="h-5 w-5" /></span>
                      <span><span className="block text-[14px] font-bold text-slate-900">{t.label}</span><span className="block text-[12px] text-slate-500">{t.hint}</span></span>
                      {on && <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-500 text-white"><Check className="h-3 w-3" /></span>}
                    </button>
                  )
                })}
              </div>
              <div className="mt-6 flex gap-3">
                <BackButton onClick={() => setStep(1)} />
                <button disabled={!category || busy === "create"} onClick={createStore} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#6366F1] py-3 text-[14px] font-bold text-white hover:bg-indigo-600 disabled:opacity-50">
                  {busy === "create" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />} {busy === "create" ? "Creating your store…" : "Continue"}
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
              <div>
                <Header icon={Wand2} title="Set up your AI assistant" sub="Torcia AI answers your customers from these details. The more you add, the better it answers." />
                <span className="mb-5 inline-block rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[12px] font-semibold text-slate-600">Category: {categoryLabel(category)}</span>
                <AssistantFields category={category} profile={profile} set={set} />
                <div className="mt-6 flex flex-wrap gap-3">
                  <button type="button" onClick={() => setStep(4)} className="rounded-xl px-4 py-3 text-[13px] font-semibold text-slate-500 hover:bg-slate-50">Skip for now</button>
                  <button disabled={busy === "ai"} onClick={() => saveAssistant(true)} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#6366F1] py-3 text-[14px] font-bold text-white hover:bg-indigo-600 disabled:opacity-50">
                    {busy === "ai" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />} Save and continue
                  </button>
                </div>
              </div>
              <aside className="h-fit rounded-2xl border border-slate-100 bg-slate-50/60 p-6">
                <h2 className="text-[15px] font-bold text-slate-900">What happens next</h2>
                <p className="mt-1 text-[13px] text-slate-500">You can change all of this later in Torcia AI settings.</p>
                <ol className="mt-5 space-y-3">
                  {[
                    { icon: Wand2, text: "Save your business details", done: assistantReady(category, profile) },
                    { icon: Package, text: category === "consultancy" || category === "hospitality" ? "Add your services and rates" : "Add your first products" },
                    { icon: MessageSquare, text: "Connect WhatsApp, Instagram or Messenger" },
                    { icon: Sparkles, text: "Torcia AI starts replying, taking orders and sending payment QRs" },
                  ].map((x) => (
                    <li key={x.text} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white px-4 py-3 text-[13px] text-slate-700">
                      <x.icon className={cn("h-4 w-4 shrink-0", x.done ? "text-emerald-500" : "text-indigo-500")} /> {x.text}
                    </li>
                  ))}
                </ol>
              </aside>
            </div>
          )}

          {step === 4 && (
            <>
              <Header icon={Sparkles} title="Choose your plan" sub="Start free and upgrade any time. Plans are paid with Khalti; payment fees are billed monthly with your plan." />
              {!tiers.length ? <div className="flex h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-slate-300" /></div> : (
                <div className="grid gap-4 md:grid-cols-3">
                  {tiers.map((t) => {
                    const paid = Number(t.price_npr) > 0
                    const popular = t.name === "plus"
                    const lim = (n: number, w: string) => `${n === -1 ? "Unlimited" : Number(n).toLocaleString("en-IN")} ${w}`
                    return (
                      <div key={t.id} className={cn("relative flex flex-col rounded-2xl border-2 p-5", popular ? "border-indigo-500" : "border-slate-200")}>
                        {popular && <span className="absolute -top-3 left-5 rounded-full bg-indigo-500 px-2.5 py-0.5 text-[11px] font-bold text-white">Most popular</span>}
                        <h3 className="text-[16px] font-bold text-slate-900">{t.display_name}</h3>
                        <p className="mt-1 text-[26px] font-black text-slate-900">{paid ? `Rs. ${Number(t.price_npr).toLocaleString("en-IN")}` : "Free"}<span className="text-[13px] font-semibold text-slate-400">{paid ? " /month" : ""}</span></p>
                        <p className="mt-1 text-[12px] font-semibold text-indigo-600">+ {formatPct(feePct(t))} per dynamic QR payment</p>
                        <ul className="mt-4 flex-1 space-y-1.5 text-[12px] text-slate-600">
                          <li>{lim(t.max_ai_replies, "AI replies / month")}</li>
                          <li>{lim(t.max_auto_orders, "AI orders / month")}</li>
                          <li>{lim(t.max_products, "products")}</li>
                          <li>{lim(t.max_channels, t.max_channels === 1 ? "channel" : "channels")}</li>
                          <li>{t.max_team_members === -1 ? "Unlimited team members" : t.max_team_members > 0 ? `${t.max_team_members} team members` : "Just you"}</li>
                        </ul>
                        <button disabled={!!busy} onClick={() => choosePlan(t)}
                          className={cn("mt-5 flex items-center justify-center gap-2 rounded-xl py-2.5 text-[13px] font-bold disabled:opacity-50", paid ? "bg-[#6366F1] text-white hover:bg-indigo-600" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}>
                          {busy === t.id && <Loader2 className="h-4 w-4 animate-spin" />} {paid ? `Choose ${t.display_name}` : "Start free"}
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
              <p className="mt-5 rounded-xl bg-slate-50 px-4 py-3 text-[12px] text-slate-500">Payment fees apply only to payments confirmed by the bank through dynamic QR (Fonepay or NepalPay), which needs a verified business. They're added to your bill at the end of each month.</p>
              <div className="mt-4"><BackButton onClick={() => setStep(3)} /></div>
            </>
          )}
        </div>

        {!adding && <button onClick={async () => { await supabase.auth.signOut(); router.push("/auth/login") }} className="mt-6 w-full text-center text-[12px] text-slate-400 hover:text-slate-600">Sign out instead</button>}
      </div>
    </div>
  )
}

function Header({ icon: Icon, title, sub }: { icon: React.ElementType; title: string; sub: string }) {
  return (
    <div className="mb-6 flex items-start gap-3">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600"><Icon className="h-5 w-5" /></div>
      <div><h1 className="text-[22px] font-bold text-slate-900">{title}</h1><p className="mt-0.5 text-[13px] text-slate-500">{sub}</p></div>
    </div>
  )
}

function BackButton({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick} className="flex items-center gap-1.5 rounded-xl px-4 py-3 text-[13px] font-semibold text-slate-600 hover:bg-slate-50"><ArrowLeft className="h-4 w-4" /> Back</button>
}
