"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Loader2, ShieldCheck, Lock, Eye, EyeOff, Smartphone } from "lucide-react"
import { createClient } from "@/lib/supabase/client"

type Stage = "loading" | "password" | "enroll" | "verify"

export default function AdminLoginPage() {
  return <Suspense fallback={null}><AdminLogin /></Suspense>
}

function AdminLogin() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const params = useSearchParams()
  const next = (() => { const n = params.get("next") || "/admin"; return n.startsWith("/admin") && !n.startsWith("//") ? n : "/admin" })()

  const [stage, setStage] = useState<Stage>("loading")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [show, setShow] = useState(false)
  const [code, setCode] = useState("")
  const [trust, setTrust] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [enroll, setEnroll] = useState<{ factorId: string; qr: string; secret: string } | null>(null)

  const checkStage = async () => {
    const res = await fetch("/api/admin/session", { cache: "no-store" })
    const data = await res.json().catch(() => ({ stage: "none" }))
    if (data.stage === "done") { router.replace(next); return }
    if (data.stage === "enroll") { await startEnroll(); return }
    if (data.stage === "verify") { setStage("verify"); return }
    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      await supabase.auth.signOut()
      setError("This account doesn't have Torcia admin access.")
    }
    setStage("password")
  }

  useEffect(() => { checkStage() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const startEnroll = async () => {
    // Remove any half-finished enrolment, then start a fresh one.
    const { data: factors } = await supabase.auth.mfa.listFactors()
    for (const f of factors?.all || []) if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id })
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Torcia admin ${new Date().toISOString().slice(0, 10)}` })
    if (error || !data) { setError("Couldn't start two-factor setup. Try again."); setStage("password"); return }
    setEnroll({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
    setStage("enroll")
  }

  const signIn = async () => {
    setBusy(true); setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) { setError("Wrong email or password."); return }
    setPassword("")
    await checkStage()
  }

  const verifyCode = async () => {
    if (!/^\d{6}$/.test(code)) { setError("Enter the 6-digit code."); return }
    setBusy(true); setError(null)
    let factorId = enroll?.factorId
    if (!factorId) {
      const { data } = await supabase.auth.mfa.listFactors()
      factorId = data?.totp?.find((f) => f.status === "verified")?.id
    }
    if (!factorId) { setBusy(false); setError("No authenticator found. Sign in again."); return }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
    if (error) { setBusy(false); setCode(""); setError("That code is wrong or expired. Use the newest code."); return }
    if (trust) await fetch("/api/admin/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "trust" }) })
    router.replace(next)
  }

  const input = "w-full rounded-xl border border-slate-700 bg-slate-800/60 px-4 py-3 text-[14px] text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.18),transparent_60%)]" />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/torcia-icon.png" alt="" className="mx-auto mb-3 h-10 w-10 object-contain" />
          <h1 className="text-[22px] font-bold text-white">Torcia Admin</h1>
          <p className="mt-1 text-[13px] text-slate-400">Staff access only. All activity is logged.</p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-2xl">
          {stage === "loading" && <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-slate-500" /></div>}

          {stage === "password" && (
            <form onSubmit={(e) => { e.preventDefault(); signIn() }} className="space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-slate-300">Email</span>
                <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-slate-300">Password</span>
                <div className="relative">
                  <input type={show ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={`${input} pr-11`} />
                  <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300">{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                </div>
              </label>
              {error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-[12px] font-semibold text-rose-300">{error}</p>}
              <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 py-3 text-[14px] font-bold text-white hover:bg-indigo-400 disabled:opacity-50">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />} Sign in
              </button>
            </form>
          )}

          {(stage === "enroll" || stage === "verify") && (
            <form onSubmit={(e) => { e.preventDefault(); verifyCode() }} className="space-y-4">
              {stage === "enroll" && enroll ? (
                <>
                  <div className="flex items-start gap-2 rounded-xl bg-indigo-500/10 p-3 text-[12px] text-indigo-200">
                    <Smartphone className="mt-0.5 h-4 w-4 shrink-0" /> Two-factor authentication is required for admins. Scan this with Google Authenticator, 1Password or Authy, then enter the code.
                  </div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={enroll.qr} alt="Authenticator QR code" className="mx-auto h-44 w-44 rounded-xl bg-white p-2" />
                  <p className="break-all text-center font-mono text-[11px] text-slate-400">Can't scan? Key: {enroll.secret}</p>
                </>
              ) : (
                <div className="flex items-start gap-2 rounded-xl bg-slate-800 p-3 text-[12px] text-slate-300">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" /> Enter the 6-digit code from your authenticator app.
                </div>
              )}
              <input inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                className={`${input} text-center font-mono text-[22px] tracking-[0.5em]`} placeholder="••••••" />
              <label className="flex items-center gap-2 text-[12px] text-slate-400">
                <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} className="rounded border-slate-600" /> Trust this device for 7 days
              </label>
              {error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-[12px] font-semibold text-rose-300">{error}</p>}
              <button disabled={busy || code.length !== 6} className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 py-3 text-[14px] font-bold text-white hover:bg-indigo-400 disabled:opacity-50">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} {stage === "enroll" ? "Turn on 2FA & continue" : "Verify"}
              </button>
              <button type="button" onClick={async () => { await supabase.auth.signOut(); setStage("password"); setCode(""); setEnroll(null) }} className="w-full text-center text-[12px] text-slate-500 hover:text-slate-300">Use a different account</button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
