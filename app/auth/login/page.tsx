"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, Fingerprint, MailCheck, ShieldCheck } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { createPasskeyClient } from "@/lib/supabase/passkey-client"
import { useAuthSettings } from "@/lib/auth-settings"
import { AuthShell, CodeBoxes, Divider, Field, FieldGroup, GoogleMark, Notice, PrimaryButton, SoftButton } from "@/components/auth/auth-shell"

type Mode = "signin" | "forgot" | "sent" | "mfa"

export default function LoginPage() {
  return <Suspense fallback={null}><Login /></Suspense>
}

/** Where to go after signing in: only same-site dashboard/onboarding paths (no open redirects). */
function safeNext(raw: string | null) {
  const n = raw || ""
  return (n.startsWith("/dashboard") || n.startsWith("/onboarding")) && !n.startsWith("//") ? n : "/dashboard"
}

const friendly = (m: string) =>
  /invalid login credentials/i.test(m) ? "That email and password don't match. Try again or reset your password."
    : /email not confirmed/i.test(m) ? "Confirm your email first. Check your inbox for the link we sent."
      : /rate|too many/i.test(m) ? "Too many attempts. Wait a minute and try again."
        : m

function Login() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const params = useSearchParams()
  const settings = useAuthSettings()
  const next = safeNext(params.get("next"))
  const [mode, setMode] = useState<Mode>("signin")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [factorId, setFactorId] = useState<string | null>(null)
  const [loading, setLoading] = useState<null | "password" | "google" | "passkey" | "reset" | "mfa">(null)
  const [error, setError] = useState(params.get("error") || "")
  const [shake, setShake] = useState(0)
  const fail = (m: string) => { setError(m); setShake((n) => n + 1) }

  // Signed in with a password but two-factor is still owed (e.g. sent back here by the middleware).
  useEffect(() => {
    supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data }) => {
      if (data?.nextLevel === "aal2" && data.currentLevel === "aal1") startMfa()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const finish = () => { router.replace(next); router.refresh() }

  const startMfa = async () => {
    const { data } = await supabase.auth.mfa.listFactors()
    const f = data?.totp?.find((x) => x.status === "verified")
    if (!f) return false
    setFactorId(f.id)
    setError("")
    setMode("mfa")
    return true
  }

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setLoading("password")
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
    if (err) { setLoading(null); return fail(friendly(err.message)) }
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    if (aal?.nextLevel === "aal2" && aal.currentLevel === "aal1" && (await startMfa())) { setLoading(null); return }
    finish()
  }

  const verifyMfa = async (v = code) => {
    if (!factorId || v.length !== 6) return
    setError("")
    setLoading("mfa")
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: v })
    if (err) { setLoading(null); setCode(""); return fail("That code didn't work. Use the newest code from your authenticator app.") }
    finish()
  }

  const google = async () => {
    setLoading("google")
    const { error: err } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` } })
    if (err) { setLoading(null); fail("Couldn't start Google sign-in.") }
  }

  const passkey = async () => {
    setError("")
    setLoading("passkey")
    const { error: err } = await createPasskeyClient().auth.signInWithPasskey()
    if (err) { setLoading(null); if (!/cancel|abort|NotAllowed/i.test(err.message)) fail("Couldn't sign in with that passkey."); return }
    finish()
  }

  const sendReset = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) return fail("Enter the email you sign in with.")
    setError("")
    setLoading("reset")
    // Same response whether or not the email exists (no account discovery).
    await supabase.auth.resetPasswordForEmail(clean, { redirectTo: `${window.location.origin}/auth/callback?next=/auth/reset` })
    setLoading(null)
    setMode("sent")
  }

  const back = <button onClick={() => { setMode("signin"); setError("") }} className="inline-flex items-center gap-1.5 font-semibold text-slate-600 transition hover:text-slate-900"><ArrowLeft className="h-3.5 w-3.5" /> Back to sign in</button>

  if (mode === "mfa") return (
    <AuthShell tabs={false} title="Two-factor check" subtitle="Enter the 6-digit code from your authenticator app."
      footer={<button onClick={async () => { await supabase.auth.signOut(); setMode("signin"); setCode("") }} className="font-semibold text-slate-600 transition hover:text-slate-900">Use a different account</button>}>
      <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-[18px] bg-white text-indigo-500 shadow-[-5px_-5px_15px_#ffffff,5px_5px_15px_#d1d5db]"><ShieldCheck className="h-7 w-7" /></div>
      <Notice>{error}</Notice>
      <form onSubmit={(e) => { e.preventDefault(); verifyMfa() }} className="space-y-5">
        <div key={shake} className={shake ? "auth-shake" : ""}>
          <CodeBoxes autoFocus value={code} onChange={(v) => { setCode(v); if (v.length === 6) verifyMfa(v) }} />
        </div>
        <PrimaryButton type="submit" loading={loading === "mfa"} disabled={loading === "mfa" || code.length !== 6}>Verify and continue</PrimaryButton>
        <p className="text-center text-[12px] text-slate-400">Lost your phone? <a href="mailto:support@torcia.tech" className="font-semibold text-indigo-600 hover:text-indigo-700">Contact support</a> to recover your account.</p>
      </form>
    </AuthShell>
  )

  if (mode === "sent") return (
    <AuthShell tabs={false} title="Check your inbox" subtitle={<>If an account exists for <b className="text-slate-700">{email.trim()}</b>, we&apos;ve sent a link to set a new password.</>} footer={back}>
      <div className="flex flex-col items-center gap-5 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-white text-emerald-500 shadow-[-5px_-5px_15px_#ffffff,5px_5px_15px_#d1d5db] animate-in zoom-in-75 duration-500"><MailCheck className="h-8 w-8" /></div>
        <p className="text-[13px] leading-relaxed text-slate-500">The link works once and expires in an hour. No email? Check spam, or send another in a minute.</p>
        <SoftButton onClick={() => setMode("forgot")}>Send another link</SoftButton>
      </div>
    </AuthShell>
  )

  if (mode === "forgot") return (
    <AuthShell tabs={false} title="Reset your password" subtitle="Enter your email and we'll send you a link to set a new one." footer={back}>
      <Notice>{error}</Notice>
      <form onSubmit={sendReset} className="space-y-5">
        <FieldGroup key={shake} error={!!error}>
          <Field label="Email address" autoFocus type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@business.com" required />
        </FieldGroup>
        <PrimaryButton type="submit" loading={loading === "reset"} disabled={loading === "reset"}>Send reset link</PrimaryButton>
      </form>
    </AuthShell>
  )

  const alt = settings?.google || settings?.passkeys
  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your Torcia merchant dashboard"
      footer={<>Don&apos;t have an account? <Link href="/auth/signup" className="font-semibold text-indigo-600 transition-colors hover:text-indigo-700">Create one free</Link></>}>
      <Notice>{error}</Notice>
      {alt && (
        <div className="space-y-3">
          {settings?.google && <SoftButton onClick={google} disabled={!!loading}><GoogleMark /> Continue with Google</SoftButton>}
          {settings?.passkeys && <SoftButton onClick={passkey} disabled={!!loading}><Fingerprint className="h-[18px] w-[18px] text-indigo-500" /> Sign in with a passkey</SoftButton>}
          <Divider />
        </div>
      )}
      <form onSubmit={signIn} className="space-y-4">
        <FieldGroup key={shake} error={!!error && shake > 0}>
          <Field label="Email address" autoFocus type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@business.com" required />
          <Field label="Password" password autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" required />
        </FieldGroup>
        <div className="flex justify-end">
          <button type="button" onClick={() => { setMode("forgot"); setError("") }} className="text-[13px] font-semibold text-indigo-600 transition hover:text-indigo-700">Forgot password?</button>
        </div>
        <PrimaryButton type="submit" loading={loading === "password"} disabled={!!loading || !email || !password}>{loading === "password" ? "Signing in…" : "Sign in"}</PrimaryButton>
      </form>
    </AuthShell>
  )
}
