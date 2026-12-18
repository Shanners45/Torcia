"use client"

import { Suspense, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, MailCheck } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { useAuthSettings } from "@/lib/auth-settings"
import { AuthShell, Divider, Field, FieldGroup, GoogleMark, Notice, PrimaryButton, SoftButton, Strength, passwordOk } from "@/components/auth/auth-shell"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export default function SignupPage() {
  return <Suspense fallback={null}><Signup /></Suspense>
}

function Signup() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const params = useSearchParams()
  const settings = useAuthSettings()
  const [name, setName] = useState("")
  // The homepage "Get Started" box passes the email along.
  const [email, setEmail] = useState(params.get("email") || "")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState<null | "email" | "google">(null)
  const [error, setError] = useState("")
  const [shake, setShake] = useState(0)
  const [sent, setSent] = useState(false)
  const clean = email.trim().toLowerCase()
  const fail = (m: string) => { setError(m); setShake((n) => n + 1) }

  const signUp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (name.trim().length < 2) return fail("Enter your full name.")
    if (!EMAIL_RE.test(clean)) return fail("Enter a valid email address.")
    if (!passwordOk(password, clean)) return fail("Use 10+ characters with letters and numbers, and don't include your email name.")
    setError("")
    setLoading("email")
    const { data, error: err } = await supabase.auth.signUp({
      email: clean, password,
      options: { data: { full_name: name.trim() }, emailRedirectTo: `${window.location.origin}/auth/callback?next=/onboarding` },
    })
    if (err) {
      setLoading(null)
      // Don't reveal whether an email is already registered.
      return fail(/registered|exists/i.test(err.message) ? "Couldn't create the account. If you already have one, sign in instead." : /rate|too many/i.test(err.message) ? "Too many attempts. Wait a minute and try again." : err.message)
    }
    // With email confirmation on there's no session until the link is clicked.
    if (!data.session) { setLoading(null); setPassword(""); setSent(true); return }
    router.replace("/onboarding")
    router.refresh()
  }

  const google = async () => {
    setLoading("google")
    const { error: err } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}/auth/callback?next=/onboarding` } })
    if (err) { setLoading(null); fail("Couldn't start Google sign-up.") }
  }

  if (sent) return (
    <AuthShell variant="signup" tabs={false} title="Confirm your email" subtitle={<>We sent a link to <b className="text-slate-700">{clean}</b>. Open it to set up your business.</>}
      footer={<button onClick={() => setSent(false)} className="inline-flex items-center gap-1.5 font-semibold text-slate-600 transition hover:text-slate-900"><ArrowLeft className="h-3.5 w-3.5" /> Use a different email</button>}>
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-white text-emerald-500 shadow-[-5px_-5px_15px_#ffffff,5px_5px_15px_#d1d5db] animate-in zoom-in-75 duration-500"><MailCheck className="h-8 w-8" /></div>
        <p className="text-[13px] text-slate-500">No email after a minute? Check your spam folder.</p>
      </div>
    </AuthShell>
  )

  return (
    <AuthShell variant="signup" title="Create your account" subtitle="Free forever on the Starter plan · No card needed"
      footer={<>Already have an account? <Link href="/auth/login" className="font-semibold text-indigo-600 transition-colors hover:text-indigo-700">Sign in</Link></>}>
      <Notice>{error}</Notice>
      {settings?.google && (
        <>
          <SoftButton onClick={google} disabled={!!loading}><GoogleMark /> Continue with Google</SoftButton>
          <Divider />
        </>
      )}
      <form onSubmit={signUp} className="space-y-4">
        <div>
          <FieldGroup key={shake} error={!!error && shake > 0}>
            <Field label="Full name" autoFocus autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Your name" required />
            <Field label="Email address" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@business.com" required />
            <Field label="Password" password autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Create a password" required />
          </FieldGroup>
          <Strength value={password} email={clean} />
        </div>
        <PrimaryButton type="submit" loading={loading === "email"} disabled={!!loading}>{loading === "email" ? "Creating your account…" : "Continue to setup"}</PrimaryButton>
        <p className="text-center text-[11px] leading-relaxed text-slate-400">By continuing you agree to our <Link href="/terms" className="underline transition hover:text-slate-600">Terms</Link> and <Link href="/privacy" className="underline transition hover:text-slate-600">Privacy Policy</Link>.</p>
      </form>
    </AuthShell>
  )
}
