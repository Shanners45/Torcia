"use client"

// Your account → Security: sign-in methods, two-factor (passkeys + authenticator app) and active sessions.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  Check, Copy, Fingerprint, KeyRound, Laptop, Loader2, Lock, LogOut, Monitor, ShieldCheck, Smartphone, Tablet, Trash2, X,
} from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { createPasskeyClient } from "@/lib/supabase/passkey-client"
import { useAuthSettings } from "@/lib/auth-settings"
import { useMerchant } from "@/lib/merchant-context"
import { Bone } from "@/components/dashboard/skeletons"
import { Badge, OptionRow, Panel, Section, btn, table } from "@/components/dashboard/kit"
import { cn, formatDate, formatDateTime } from "@/lib/utils"

/* ── helpers ─────────────────────────────────────────────────────────────────────────── */

export function describeDevice(ua: string | null | undefined): { label: string; kind: "phone" | "tablet" | "desktop" } {
  const u = ua || ""
  const browser = /Edg\//.test(u) ? "Edge" : /OPR\//.test(u) ? "Opera" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /Firefox\//.test(u) ? "Firefox"
    : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : u ? "Browser" : "Unknown browser"
  const os = /Windows/.test(u) ? "Windows" : /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android"
    : /Mac OS X|Macintosh/.test(u) ? "macOS" : /CrOS/.test(u) ? "ChromeOS" : /Linux/.test(u) ? "Linux" : "unknown device"
  const kind = /iPad|Tablet/.test(u) ? "tablet" : /Mobi|iPhone|Android.+Mobile/.test(u) ? "phone" : "desktop"
  return { label: `${browser} on ${os}`, kind }
}

const ago = (iso?: string | null) => {
  if (!iso) return "Unknown"
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 120) return "Active now"
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  if (s < 86400 * 7) return `${Math.round(s / 86400)} d ago`
  return formatDate(iso)
}

const field = "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[13px] outline-none transition focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50"

export function Modal({ open, onClose, title, description, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", k)
    return () => window.removeEventListener("keydown", k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-[2px] animate-in fade-in duration-150 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" className="w-full max-w-md overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl animate-in slide-in-from-bottom-4 duration-200 sm:rounded-2xl sm:zoom-in-95 sm:slide-in-from-bottom-0">
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0 flex-1"><h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>{description && <p className="mt-0.5 text-[13px] text-slate-500">{description}</p>}</div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"><X className="h-4 w-4" /></button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

function CodeInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <input autoFocus={autoFocus} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000"
      className={cn(field, "text-center font-mono text-[20px] tracking-[0.5em] placeholder:text-slate-300")} />
  )
}

const GoogleIcon = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden><path fill="#4285F4" d="M22.6 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h5.9a5 5 0 0 1-2.2 3.3v2.8h3.6c2.1-1.9 3.3-4.8 3.3-8.1z" /><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9A11 11 0 0 0 12 23z" /><path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 9.9l3.7-2.8z" /><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4z" /></svg>
)

/* ── page ────────────────────────────────────────────────────────────────────────────── */

type Factor = { id: string; friendly_name?: string; factor_type: string; status: string; created_at: string; updated_at: string }
type Passkey = { id: string; friendly_name?: string; created_at: string; last_used_at?: string }

export function SecuritySettings() {
  const supabase = useMemo(() => createClient(), [])
  const settings = useAuthSettings()
  const { refreshMerchant } = useMerchant()
  const [factors, setFactors] = useState<Factor[] | null>(null)
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null)

  const loadFactors = useCallback(async () => {
    const { data } = await supabase.auth.mfa.listFactors()
    setFactors(((data?.all || []) as Factor[]).filter((f) => f.factor_type === "totp"))
  }, [supabase])

  const loadPasskeys = useCallback(async () => {
    if (!settings?.passkeys) { setPasskeys([]); return }
    const { data } = await createPasskeyClient().auth.passkey.list()
    setPasskeys((data as Passkey[]) || [])
  }, [settings?.passkeys])

  useEffect(() => { loadFactors() }, [loadFactors])
  useEffect(() => { if (settings) loadPasskeys() }, [settings, loadPasskeys])

  const totp = factors?.find((f) => f.status === "verified")
  const twoFactorOn = !!totp || (passkeys?.length || 0) > 0

  return (
    <div className="space-y-10">
      <SignInMethods googleAvailable={!!settings?.google} onChanged={refreshMerchant} />

      <Section title={<span className="inline-flex items-center gap-2">Two-factor authentication {factors && (twoFactorOn ? <Badge dot tone="green">On</Badge> : <Badge dot tone="amber">Off</Badge>)}</span>}
        description="A second step after your password, so a leaked password alone can't open your stores.">
        {!factors || !settings ? <Bone className="h-36 w-full rounded-2xl" /> : (
          <Panel>
            <PasskeyRows available={settings.passkeys} passkeys={passkeys || []} reload={loadPasskeys} />
            <AuthenticatorRow factor={totp} reload={loadFactors} hasPending={!!factors.find((f) => f.status !== "verified")} />
          </Panel>
        )}
      </Section>

      <ActiveSessions />
    </div>
  )
}

/* ── Sign-in methods ─────────────────────────────────────────────────────────────────── */

function SignInMethods({ googleAvailable, onChanged }: { googleAvailable: boolean; onChanged: () => void }) {
  const supabase = useMemo(() => createClient(), [])
  const { user } = useMerchant()
  const [pwOpen, setPwOpen] = useState(false)
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" })
  const [saving, setSaving] = useState(false)
  const [linking, setLinking] = useState(false)
  const identities: { provider: string; identity_data?: Record<string, unknown> }[] = user?.identities || []
  const google = identities.find((i) => i.provider === "google")
  const hasPassword = identities.some((i) => i.provider === "email") || (user?.app_metadata?.providers || []).includes("email")
  const changedAt = (user?.user_metadata?.password_changed_at as string | undefined) || (hasPassword ? user?.created_at : undefined)
  const strong = pw.next.length >= 10 && /[A-Za-z]/.test(pw.next) && /[0-9]/.test(pw.next)

  const changePassword = async () => {
    if (!user?.email) return
    if (!strong) return toast.error("Use at least 10 characters with letters and numbers.")
    if (pw.next !== pw.confirm) return toast.error("The new passwords don't match.")
    if (pw.next === pw.current) return toast.error("Pick a password you haven't used here.")
    setSaving(true)
    // Re-check the current password first (protects an unattended, signed-in browser).
    const { error: reauth } = await supabase.auth.signInWithPassword({ email: user.email, password: pw.current })
    if (reauth) { setSaving(false); return toast.error("Your current password is incorrect.") }
    const { error } = await supabase.auth.updateUser({ password: pw.next, data: { password_changed_at: new Date().toISOString() } })
    setSaving(false)
    if (error) return toast.error(error.message || "Couldn't change your password.")
    setPw({ current: "", next: "", confirm: "" })
    setPwOpen(false)
    toast.success("Password changed")
    onChanged()
  }

  const linkGoogle = async () => {
    setLinking(true)
    const { error } = await supabase.auth.linkIdentity({ provider: "google", options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/dashboard/account?tab=security")}` } })
    if (error) { setLinking(false); toast.error(error.message.includes("manual linking") ? "Linking Google isn't switched on for Torcia yet." : "Couldn't connect Google. Try again.") }
  }
  const unlinkGoogle = async () => {
    if (!google) return
    if (identities.length < 2) return toast.error("Keep at least one way to sign in.")
    const { error } = await supabase.auth.unlinkIdentity(google as any)
    if (error) return toast.error("Couldn't disconnect Google.")
    toast.success("Google disconnected")
    onChanged()
  }

  return (
    <Section title="Sign-in methods" description="How you get into Torcia. Keep at least one. Passkeys are under two-factor below.">
      <Panel>
        <OptionRow icon={Lock} title="Password" badge={hasPassword ? <Badge dot tone="green">Set</Badge> : <Badge tone="slate">Not set</Badge>}
          description={changedAt ? `Last changed ${formatDate(changedAt)}` : "Sign in with your email and a password."}
          action={<button onClick={() => setPwOpen((v) => !v)} className={btn.secondary}>{pwOpen ? "Cancel" : "Change password"}</button>} />
        {pwOpen && (
          <form onSubmit={(e) => { e.preventDefault(); changePassword() }} className="border-t border-slate-100 bg-slate-50/50 animate-in fade-in slide-in-from-top-1 duration-200">
            <div className="grid gap-4 px-5 py-4 sm:grid-cols-3">
              <label className="block text-[12px] font-medium text-slate-600">Current password
                <input autoFocus type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className={cn(field, "mt-1.5")} />
              </label>
              <label className="block text-[12px] font-medium text-slate-600">New password
                <input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className={cn(field, "mt-1.5", pw.next && !strong && "border-amber-300")} />
                <PasswordMeter value={pw.next} />
              </label>
              <label className="block text-[12px] font-medium text-slate-600">Confirm new password
                <input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} className={cn(field, "mt-1.5", pw.confirm && pw.confirm !== pw.next && "border-amber-300")} />
              </label>
            </div>
            <div className="flex items-center justify-between gap-3 px-5 pb-4">
              <p className="text-[12px] text-slate-500">At least 10 characters, with letters and numbers.</p>
              <button type="submit" disabled={saving || !pw.current || !pw.next || !pw.confirm} className={btn.primary}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Save password
              </button>
            </div>
          </form>
        )}
        <OptionRow media={<GoogleIcon />} title="Google" badge={google ? <Badge dot tone="green">Connected</Badge> : undefined}
          description={google ? `Signed in as ${(google.identity_data?.email as string) || "your Google account"}` : googleAvailable ? "Sign in with your Google account" : "Sign in with Google is coming soon"}
          action={google
            ? <button onClick={unlinkGoogle} className={btn.ghost}>Disconnect</button>
            : <button onClick={linkGoogle} disabled={!googleAvailable || linking} className={btn.secondary}>{linking && <Loader2 className="h-4 w-4 animate-spin" />}{googleAvailable ? "Connect" : "Not available yet"}</button>} />
      </Panel>
    </Section>
  )
}

export function PasswordMeter({ value }: { value: string }) {
  if (!value) return null
  const score = [value.length >= 10, /[a-z]/.test(value) && /[A-Z]/.test(value), /[0-9]/.test(value), /[^A-Za-z0-9]/.test(value), value.length >= 14].filter(Boolean).length
  const label = score <= 1 ? "Weak" : score <= 3 ? "Okay" : "Strong"
  const color = score <= 1 ? "bg-rose-500" : score <= 3 ? "bg-amber-500" : "bg-emerald-500"
  return (
    <span className="mt-2 flex items-center gap-2">
      <span className="flex flex-1 gap-1">{[0, 1, 2, 3, 4].map((i) => <span key={i} className={cn("h-1 flex-1 rounded-full transition-colors", i < score ? color : "bg-slate-200")} />)}</span>
      <span className="w-12 text-right text-[11px] font-medium text-slate-500">{label}</span>
    </span>
  )
}

/* ── Passkeys ────────────────────────────────────────────────────────────────────────── */

function PasskeyRows({ available, passkeys, reload }: { available: boolean; passkeys: Passkey[]; reload: () => void }) {
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState<Passkey | null>(null)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const supported = typeof window !== "undefined" && !!window.PublicKeyCredential

  const add = async () => {
    setAdding(true)
    const { error } = await createPasskeyClient().auth.registerPasskey()
    setAdding(false)
    if (error) return toast.error(/cancel|abort|NotAllowed/i.test(error.message) ? "Passkey setup was cancelled." : "Couldn't add the passkey.")
    toast.success("Passkey added")
    reload()
  }
  const rename = async () => {
    if (!renaming) return
    const v = name.trim()
    if (!v || v.length > 120) return toast.error("Give it a name up to 120 characters.")
    setBusy(renaming.id)
    const { error } = await createPasskeyClient().auth.passkey.update({ passkeyId: renaming.id, friendlyName: v })
    setBusy(null)
    if (error) return toast.error("Couldn't rename it.")
    setRenaming(null)
    reload()
  }
  const remove = async (p: Passkey) => {
    if (!confirm(`Remove "${p.friendly_name || "Passkey"}"? You won't be able to sign in with it any more.`)) return
    setBusy(p.id)
    const { error } = await createPasskeyClient().auth.passkey.delete({ passkeyId: p.id })
    setBusy(null)
    if (error) return toast.error("Couldn't remove it.")
    toast.success("Passkey removed")
    reload()
  }

  return (
    <>
      <OptionRow icon={Fingerprint} title="Passkeys" badge={<Badge tone="indigo">Recommended</Badge>}
        description={available ? "Sign in with Touch ID, Face ID, Windows Hello or a security key." : "Sign in with Touch ID, Face ID or Windows Hello. Coming soon to Torcia."}
        action={<button onClick={add} disabled={!available || !supported || adding} className={available ? btn.primary : btn.secondary}>
          {adding && <Loader2 className="h-4 w-4 animate-spin" />}{!available ? "Coming soon" : !supported ? "Not supported here" : "Add passkey"}
        </button>} />
      {passkeys.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-3 border-t border-slate-100 py-3 pl-[68px] pr-5">
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-900">{p.friendly_name || "Passkey"}</span>
          <span className="text-[12px] text-slate-500">Added {formatDate(p.created_at)}{p.last_used_at ? ` · last used ${ago(p.last_used_at).toLowerCase()}` : ""}</span>
          <button onClick={() => { setRenaming(p); setName(p.friendly_name || "") }} className={btn.ghost}>Rename</button>
          <button onClick={() => remove(p)} disabled={busy === p.id} className={btn.ghost}>{busy === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "Remove"}</button>
        </div>
      ))}
      <Modal open={!!renaming} onClose={() => setRenaming(null)} title="Rename passkey" description="So you can tell your devices apart."
        footer={<><button onClick={() => setRenaming(null)} className={btn.secondary}>Cancel</button><button onClick={rename} disabled={!!busy} className={btn.primary}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Save</button></>}>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} onKeyDown={(e) => { if (e.key === "Enter") rename() }} className={field} placeholder="e.g. Work laptop" />
      </Modal>
    </>
  )
}

/* ── Authenticator app (TOTP) ────────────────────────────────────────────────────────── */

function AuthenticatorRow({ factor, reload, hasPending }: { factor?: Factor; reload: () => void; hasPending: boolean }) {
  const supabase = useMemo(() => createClient(), [])
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [starting, setStarting] = useState(false)
  const [code, setCode] = useState("")
  const [verifying, setVerifying] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removeCode, setRemoveCode] = useState("")
  const [needCode, setNeedCode] = useState(false)

  const start = async () => {
    setStarting(true)
    // Clear half-finished setups first, or enrolling again fails.
    if (hasPending) {
      const { data } = await supabase.auth.mfa.listFactors()
      for (const f of (data?.all || []).filter((x) => x.status !== "verified")) await supabase.auth.mfa.unenroll({ factorId: f.id })
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}`, issuer: "Torcia" })
    setStarting(false)
    if (error || !data) return toast.error(error?.message || "Couldn't start setup.")
    setCode("")
    setSetup({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
  }

  const verify = async () => {
    if (!setup || code.length !== 6) return
    setVerifying(true)
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.id, code })
    setVerifying(false)
    if (error) return toast.error("That code didn't match. Check the time on your phone and try the newest code.")
    setSetup(null)
    toast.success("Two-factor is on. You'll be asked for a code when you sign in.")
    reload()
  }

  const cancelSetup = async () => {
    if (setup) await supabase.auth.mfa.unenroll({ factorId: setup.id })
    setSetup(null)
    reload()
  }

  const remove = async () => {
    if (!factor) return
    setRemoving(true)
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    if (aal?.currentLevel !== "aal2") {
      if (!needCode) { setNeedCode(true); setRemoving(false); return }
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: removeCode })
      if (error) { setRemoving(false); return toast.error("That code didn't match.") }
    }
    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id })
    setRemoving(false)
    if (error) return toast.error("Couldn't turn it off. Try again.")
    setNeedCode(false); setRemoveCode("")
    await supabase.auth.refreshSession()
    toast.success("Authenticator app removed")
    reload()
  }

  return (
    <>
      <OptionRow icon={ShieldCheck} title="Authenticator app" badge={factor ? <Badge dot tone="green">On</Badge> : undefined}
        description={factor ? `Added ${formatDate(factor.created_at)}. Asks for a 6-digit code when you sign in.` : "Enter a one-time code from an app like Google Authenticator, Microsoft Authenticator or 1Password."}
        action={factor
          ? <button onClick={() => { setNeedCode(false); setRemoveCode(""); remove() }} disabled={removing} className={btn.ghost}>{removing && <Loader2 className="h-4 w-4 animate-spin" />}Remove</button>
          : <button onClick={start} disabled={starting} className={btn.secondary}>{starting && <Loader2 className="h-4 w-4 animate-spin" />}Set up</button>} />

      <Modal open={!!setup} onClose={cancelSetup} title="Set up an authenticator app" description="Scan the code with your app, then enter the 6-digit code it shows."
        footer={<><button onClick={cancelSetup} className={btn.secondary}>Cancel</button><button onClick={verify} disabled={verifying || code.length !== 6} className={btn.primary}>{verifying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Turn on</button></>}>
        {setup && (
          <div className="space-y-4">
            <ol className="space-y-1 text-[13px] text-slate-600">
              <li><b className="text-slate-900">1.</b> Open Google Authenticator, Microsoft Authenticator or 1Password.</li>
              <li><b className="text-slate-900">2.</b> Add an account and scan this QR code.</li>
            </ol>
            <div className="flex justify-center rounded-xl border border-slate-200 bg-white p-3">
              <img src={setup.qr} alt="QR code for your authenticator app" className="h-44 w-44" />
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Can't scan?</span>
              <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-slate-700">{setup.secret}</code>
              <button onClick={() => { navigator.clipboard.writeText(setup.secret); toast.success("Key copied") }} aria-label="Copy key" className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"><Copy className="h-3.5 w-3.5" /></button>
            </div>
            <label className="block text-[12px] font-medium text-slate-600"><span className="mb-1.5 block"><b className="text-slate-900">3.</b> Enter the 6-digit code</span>
              <CodeInput value={code} onChange={setCode} />
            </label>
          </div>
        )}
      </Modal>

      <Modal open={needCode} onClose={() => setNeedCode(false)} title="Confirm it's you" description="Enter a code from your authenticator app to turn two-factor off."
        footer={<><button onClick={() => setNeedCode(false)} className={btn.secondary}>Cancel</button><button onClick={remove} disabled={removing || removeCode.length !== 6} className={btn.danger}>{removing && <Loader2 className="h-4 w-4 animate-spin" />}Remove</button></>}>
        <CodeInput autoFocus value={removeCode} onChange={setRemoveCode} />
      </Modal>
    </>
  )
}

/* ── Active sessions ─────────────────────────────────────────────────────────────────── */

type SessionRow = { id: string; created_at: string; last_used_at: string; user_agent: string | null; ip: string | null; aal: string; is_current: boolean }

function ActiveSessions() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const [data, setData] = useState<{ current: { ip: string | null; userAgent: string }; sessions: SessionRow[] | null } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch("/api/account/sessions")
    if (res.ok) setData(await res.json())
  }, [])
  useEffect(() => { load() }, [load])

  const rows: SessionRow[] = data
    ? data.sessions?.length
      ? data.sessions
      : [{ id: "current", created_at: "", last_used_at: new Date().toISOString(), user_agent: data.current.userAgent, ip: data.current.ip, aal: "", is_current: true }]
    : []
  const others = rows.filter((r) => !r.is_current).length

  const revoke = async (id: string) => {
    setBusy(id)
    const res = await fetch("/api/account/sessions", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) })
    const d = await res.json().catch(() => ({}))
    setBusy(null)
    if (!res.ok) return toast.error(d.error || "Couldn't sign that device out.")
    toast.success("Device signed out")
    load()
  }
  const signOut = async (scope: "others" | "global") => {
    setBusy(scope)
    await supabase.auth.signOut({ scope })
    setBusy(null)
    if (scope === "global") { router.push("/auth/login"); router.refresh(); return }
    toast.success("Signed out of your other devices")
    load()
  }

  return (
    <Section title={<span className="inline-flex items-baseline gap-2">Active sessions <span className="text-[13px] font-normal text-slate-400">{data ? rows.length : ""}</span></span>}
      description="Devices signed in to your account. Sign out any you don't recognise, then change your password."
      right={others > 0 ? <button onClick={() => signOut("others")} disabled={!!busy} className={btn.secondary}>{busy === "others" && <Loader2 className="h-4 w-4 animate-spin" />}Sign out other devices</button> : undefined}>
      <Panel>
        {!data ? <div className="p-5"><Bone className="h-10 w-full" /></div> : (
          <div className={table.wrap}>
            <table className={cn(table.table, "min-w-[620px]")}>
              <thead><tr className={table.headRow}><th className={table.th}>Device</th><th className={table.th}>IP address</th><th className={table.th}>Last used</th><th className={cn(table.th, "text-right")}><span className="sr-only">Actions</span></th></tr></thead>
              <tbody className={table.body}>
                {rows.map((r) => {
                  const d = describeDevice(r.user_agent)
                  const Icon = d.kind === "phone" ? Smartphone : d.kind === "tablet" ? Tablet : r.user_agent ? Monitor : Laptop
                  return (
                    <tr key={r.id} className={table.row}>
                      <td className={table.td}>
                        <div className="flex items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500"><Icon className="h-4 w-4" /></span>
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">{d.label}{r.is_current && <Badge dot tone="green">This device</Badge>}{r.aal === "aal2" && <Badge tone="slate">2FA</Badge>}</p>
                            {r.created_at && <p className="text-[12px] text-slate-400">Signed in {formatDateTime(r.created_at)}</p>}
                          </div>
                        </div>
                      </td>
                      <td className={cn(table.td, "font-mono text-[12px] text-slate-600")}><span className="block max-w-[220px] break-all">{r.ip || "Unknown"}</span></td>
                      <td className={cn(table.td, "whitespace-nowrap text-slate-600")}>{r.is_current ? "Active now" : ago(r.last_used_at)}</td>
                      <td className={cn(table.td, "text-right")}>
                        {r.is_current
                          ? <button onClick={() => signOut("global")} disabled={!!busy} className={btn.ghost}><LogOut className="h-4 w-4" /> Sign out everywhere</button>
                          : <button onClick={() => revoke(r.id)} disabled={!!busy} className={btn.ghost}>{busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Sign out</button>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {data && data.sessions === null && <p className="mt-2 text-[12px] text-slate-400">Showing this device only. Your other devices will be listed here once session tracking is switched on.</p>}
    </Section>
  )
}

