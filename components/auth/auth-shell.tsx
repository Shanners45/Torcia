"use client"

// Sign-in / sign-up layout in Torcia's original look (soft #f4f6f8, indigo/purple glow, neumorphic card)
// with iOS-style grouped fields. Fits one screen; the brand panel shows from lg up.
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState, type InputHTMLAttributes, type ReactNode } from "react"
import { ArrowLeft, Check, Eye, EyeOff, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"

/* ── Layout ──────────────────────────────────────────────────────────────────────── */

export function AuthShell({ variant = "login", title, subtitle, children, footer, tabs = true }: {
  variant?: "login" | "signup"; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; tabs?: boolean
}) {
  return (
    <div className="relative flex h-[100dvh] w-full overflow-hidden bg-[#f4f6f8]">
      <div aria-hidden className="auth-blob absolute left-0 top-0 h-[800px] w-[800px] -translate-x-1/3 -translate-y-1/3 rounded-full bg-indigo-200/50 blur-[100px]" />
      <div aria-hidden className="auth-blob absolute bottom-0 right-0 h-[600px] w-[600px] translate-x-1/3 translate-y-1/3 rounded-full bg-purple-200/50 blur-[100px] [animation-delay:-7s]" />

      <Link href="/" className="absolute left-5 top-5 z-50 flex items-center gap-2 rounded-full border border-white/60 bg-white/90 px-4 py-2 text-sm font-medium text-slate-600 shadow-sm backdrop-blur-md transition-all hover:bg-white hover:shadow-md lg:left-8 lg:top-8">
        <ArrowLeft className="h-4 w-4" /> Back to home
      </Link>

      <div className="z-10 flex h-full w-full">
        <BrandPanel variant={variant} />

        <div className="relative z-10 flex flex-1 items-center justify-center overflow-y-auto px-4 py-20 sm:px-8 lg:py-8">
          <div className="auth-card w-full max-w-[420px] rounded-[2.5rem] border-2 border-white/60 bg-[#f4f6f8] p-6 shadow-[-20px_-20px_60px_#ffffff,20px_20px_60px_#d1d5db] sm:p-9">
            <img src="/torcia-full.png" alt="Torcia" className="mx-auto mb-6 h-9 object-contain lg:hidden" />
            {tabs && <AuthTabs />}
            <div className="auth-rise" style={{ animationDelay: "60ms" }}>
              <h2 className="text-[26px] font-bold leading-tight tracking-tight text-slate-800">{title}</h2>
              {subtitle && <p className="mt-1.5 text-[14px] leading-relaxed text-slate-500">{subtitle}</p>}
            </div>
            <div className="auth-rise mt-6" style={{ animationDelay: "120ms" }}>{children}</div>
            {footer && <div className="auth-rise mt-6 text-center text-[13px] text-slate-500" style={{ animationDelay: "180ms" }}>{footer}</div>}
          </div>
        </div>
      </div>
    </div>
  )
}

function BrandPanel({ variant }: { variant: "login" | "signup" }) {
  return (
    <div className="relative hidden flex-col overflow-y-auto px-16 pb-10 pt-28 lg:flex lg:w-1/2 [@media(max-height:820px)]:pt-24">
      <div className="relative z-10 my-auto pl-12">
        <img src="/torcia-full.png" alt="Torcia" className="auth-rise mb-12 h-14 w-auto object-contain [@media(max-height:820px)]:mb-7 [@media(max-height:820px)]:h-11" />
        {variant === "login" ? (
          <>
            <h1 className="auth-rise mb-6 text-5xl font-bold leading-tight text-slate-800 [@media(max-height:820px)]:mb-4 [@media(max-height:820px)]:text-[40px]" style={{ animationDelay: "80ms" }}>
              Your store kept<br />selling while<br />
              <span className="bg-gradient-to-r from-indigo-500 to-purple-500 bg-clip-text text-transparent">you were away.</span>
            </h1>
            <p className="auth-rise max-w-md text-lg leading-relaxed text-slate-500 [@media(max-height:820px)]:text-base" style={{ animationDelay: "160ms" }}>
              Sign in to see new chats, orders and payments, and pick up right where Torcia AI left off.
            </p>
            <ActivityFeed />
          </>
        ) : (
          <>
            <h1 className="auth-rise mb-6 text-5xl font-bold leading-tight text-slate-800 [@media(max-height:820px)]:mb-4 [@media(max-height:820px)]:text-[40px]" style={{ animationDelay: "80ms" }}>
              Sell smarter<br />with AI-powered<br />
              <span className="bg-gradient-to-r from-indigo-500 to-purple-500 bg-clip-text text-transparent">commerce.</span>
            </h1>
            <p className="auth-rise max-w-md text-lg leading-relaxed text-slate-500 [@media(max-height:820px)]:text-base" style={{ animationDelay: "140ms" }}>
              Set up in about five minutes. Here&apos;s what you get from day one:
            </p>
            <div className="mt-7 space-y-3.5 [@media(max-height:820px)]:mt-5 [@media(max-height:820px)]:space-y-2.5">
              {["WhatsApp, Instagram & Messenger in one inbox", "AI replies 24/7 from your own products", "Orders taken right in the chat", "Payment QR with automatic verification", "Doorstep delivery updates for customers"].map((f, i) => (
                <div key={f} className="auth-rise flex items-center gap-3" style={{ animationDelay: `${200 + i * 80}ms` }}>
                  <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-white text-indigo-500 shadow-sm"><Check className="h-3.5 w-3.5" strokeWidth={3} /></div>
                  <span className="text-[15px] font-medium text-slate-600">{f}</span>
                </div>
              ))}
            </div>
            <div className="auth-rise mt-10 flex items-center gap-4 [@media(max-height:820px)]:mt-6" style={{ animationDelay: "640ms" }}>
              <div className="flex -space-x-3">
                {["SM", "RK", "AP", "NS"].map((init) => (
                  <div key={init} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-[#f4f6f8] bg-white text-xs font-bold text-slate-700 shadow-sm">{init}</div>
                ))}
              </div>
              <div><p className="text-sm font-medium text-slate-800">100+ merchants</p><p className="text-xs text-slate-500">already selling with Torcia</p></div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/* Sign-in panel: iOS-style notification stack of what happened while the merchant was away. */
const TICKS = [
  { t: "New order #1042", d: "Black hoodie · M · Rs. 2,450", c: "bg-indigo-500" },
  { t: "Payment received", d: "Rs. 2,450 · verified automatically", c: "bg-emerald-500" },
  { t: "Torcia AI replied", d: "“Yes, size M is in stock 🙌”", c: "bg-purple-500" },
  { t: "Out for delivery", d: "Order #1039 · rider on the way", c: "bg-amber-500" },
]
function ActivityFeed() {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const t = setInterval(() => setI((x) => (x + 1) % TICKS.length), 2600)
    return () => clearInterval(t)
  }, [])
  // Newest on top, the previous two fanned out behind it like stacked notifications.
  const order = [0, 1, 2].map((n) => TICKS[(i - n + TICKS.length) % TICKS.length])
  return (
    <div className="auth-rise relative mt-12 h-[132px] max-w-sm [@media(max-height:820px)]:mt-8" style={{ animationDelay: "240ms" }}>
      {order.map((k, n) => (
        <div key={`${k.t}-${i}-${n}`} aria-hidden={n > 0}
          className={cn("absolute inset-x-0 top-0 flex items-center gap-3 rounded-2xl border border-white/70 bg-white/80 p-3.5 shadow-[0_10px_30px_-12px_rgba(15,23,42,.18)] backdrop-blur-xl transition-all duration-500",
            n === 0 && "focus-in z-30", n === 1 && "z-20 translate-y-[18px] scale-[.95] opacity-70", n === 2 && "z-10 translate-y-[34px] scale-[.9] opacity-40")}>
          <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", k.c)}><img src="/torcia-icon.png" alt="" className="h-5 w-5 object-contain brightness-0 invert" /></span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center justify-between text-[13px] font-semibold text-slate-800">{k.t}<span className="text-[11px] font-normal text-slate-400">{n === 0 ? "now" : `${n * 2}m ago`}</span></p>
            <p className="truncate text-[12px] text-slate-500">{k.d}</p>
          </div>
        </div>
      ))}
    </div>
  )
}

/* iOS segmented control: Sign in | Create account, with a sliding thumb. */
function AuthTabs() {
  const path = usePathname()
  const signup = path.startsWith("/auth/signup")
  return (
    <div className="auth-rise relative mb-7 grid grid-cols-2 rounded-[14px] bg-slate-200/70 p-[3px]">
      <span aria-hidden className={cn("absolute bottom-[3px] top-[3px] w-[calc(50%-3px)] rounded-[11px] bg-white shadow-[0_3px_8px_rgba(0,0,0,.12),0_3px_1px_rgba(0,0,0,.04)] transition-transform duration-300 ease-[cubic-bezier(.3,.7,.2,1)]", signup ? "translate-x-full" : "translate-x-0")} style={{ left: 3 }} />
      <Link href="/auth/login" className={cn("relative z-10 py-1.5 text-center text-[13px] font-semibold transition-colors", !signup ? "text-slate-900" : "text-slate-500")}>Sign in</Link>
      <Link href="/auth/signup" className={cn("relative z-10 py-1.5 text-center text-[13px] font-semibold transition-colors", signup ? "text-slate-900" : "text-slate-500")}>Create account</Link>
    </div>
  )
}

/* ── iOS grouped fields ──────────────────────────────────────────────────────────── */

export function FieldGroup({ children, error }: { children: ReactNode; error?: boolean }) {
  return <div className={cn("divide-y divide-slate-100 overflow-hidden rounded-2xl border bg-white/90 shadow-[0_1px_2px_rgba(15,23,42,.04)] backdrop-blur-sm transition-colors", error ? "auth-shake border-rose-200" : "border-slate-200/80")}>{children}</div>
}

export function Field({ label, right, password, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; right?: ReactNode; password?: boolean }) {
  const [show, setShow] = useState(false)
  return (
    <label className="group block px-4 pb-2.5 pt-2 transition-colors focus-within:bg-indigo-50/40">
      <span className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400 transition-colors group-focus-within:text-indigo-500">{label}{right}</span>
      <span className="relative mt-0.5 flex items-center">
        <input {...props} type={password ? (show ? "text" : "password") : props.type}
          className="w-full bg-transparent text-[15px] text-slate-900 placeholder:text-slate-300 outline-none disabled:opacity-60" />
        {password && (
          <button type="button" tabIndex={-1} onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"} className="ml-2 rounded-md p-1 text-slate-400 transition hover:text-slate-600">
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </span>
    </label>
  )
}

export function PrimaryButton({ loading, children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button {...props} className={cn("flex h-12 w-full items-center justify-center gap-2 rounded-full bg-slate-900 text-[15px] font-semibold text-white shadow-[0_10px_24px_-10px_rgba(15,23,42,.6)] transition-all duration-300 hover:bg-slate-800 hover:shadow-[0_14px_28px_-10px_rgba(79,70,229,.45)] active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-50", props.className)}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}{children}
    </button>
  )
}

export function SoftButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...props} className={cn("flex h-12 w-full items-center justify-center gap-2.5 rounded-full border-2 border-white/60 bg-[#f4f6f8] text-[14px] font-semibold text-slate-800 shadow-[-5px_-5px_15px_#ffffff,5px_5px_15px_#d1d5db] transition-all hover:shadow-[inset_-5px_-5px_15px_#ffffff,inset_5px_5px_15px_#d1d5db] disabled:opacity-50", props.className)}>
      {children}
    </button>
  )
}

export function Notice({ tone = "error", children }: { tone?: "error" | "success"; children?: ReactNode }) {
  if (!children) return null
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("mb-4 rounded-2xl border px-4 py-3 text-[13px] font-medium focus-in", tone === "error" ? "border-red-200 bg-red-50 text-red-600" : "border-emerald-200 bg-emerald-50 text-emerald-700")}>{children}</div>
  )
}

export function Divider() {
  return <div className="my-5 flex items-center gap-3 text-[12px] text-slate-400"><span className="h-px flex-1 bg-slate-300/60" />or<span className="h-px flex-1 bg-slate-300/60" /></div>
}

/** Password strength (iOS-like capsule bar) and the checklist under it. */
export function Strength({ value, email = "" }: { value: string; email?: string }) {
  if (!value) return null
  const name = email.trim().toLowerCase().split("@")[0]
  const rules = [
    { ok: value.length >= 10, l: "10+ characters" },
    { ok: /[A-Za-z]/.test(value) && /[0-9]/.test(value), l: "Letters & numbers" },
    { ok: !(name && value.toLowerCase().includes(name)), l: "Not your email" },
  ]
  const score = [value.length >= 10, /[a-z]/.test(value) && /[A-Z]/.test(value), /[0-9]/.test(value), /[^A-Za-z0-9]/.test(value), value.length >= 14].filter(Boolean).length
  const color = score <= 1 ? "bg-red-400" : score <= 3 ? "bg-amber-400" : "bg-emerald-500"
  return (
    <div className="mt-3 px-1 animate-in fade-in duration-300">
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-200"><div className={cn("h-full rounded-full transition-all duration-500 ease-out", color)} style={{ width: `${Math.max(12, score * 20)}%` }} /></div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {rules.map((r) => <span key={r.l} className={cn("inline-flex items-center gap-1 text-[12px] transition-colors duration-300", r.ok ? "text-emerald-600" : "text-slate-400")}><Check className="h-3 w-3" strokeWidth={3} />{r.l}</span>)}
      </div>
    </div>
  )
}
export const passwordOk = (v: string, email = "") => {
  const name = email.trim().toLowerCase().split("@")[0]
  return v.length >= 10 && /[A-Za-z]/.test(v) && /[0-9]/.test(v) && !(name && v.toLowerCase().includes(name))
}

export const GoogleMark = () => (
  <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden><path fill="#4285F4" d="M22.6 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h5.9a5 5 0 0 1-2.2 3.3v2.8h3.6c2.1-1.9 3.3-4.8 3.3-8.1z" /><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9A11 11 0 0 0 12 23z" /><path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 9.9l3.7-2.8z" /><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4z" /></svg>
)

/* 6 separate iOS-style code boxes backed by one input (paste-friendly). */
export function CodeBoxes({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="group relative block">
      <input autoFocus={autoFocus} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={value} aria-label="6-digit code"
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
        className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0" />
      <span className="grid grid-cols-6 gap-2">
        {Array.from({ length: 6 }).map((_, i) => {
          const ch = value[i]
          const active = i === Math.min(value.length, 5)
          return (
            <span key={i} className={cn("flex h-14 items-center justify-center rounded-2xl border bg-white text-[22px] font-semibold text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,.05)] transition-all duration-200",
              active ? "border-slate-200 group-focus-within:border-indigo-400 group-focus-within:ring-4 group-focus-within:ring-indigo-100" : "border-slate-200", ch && "scale-100 border-slate-300")}>
              {ch ? <span className="animate-in zoom-in-50 duration-150">{ch}</span> : null}
            </span>
          )
        })}
      </span>
    </label>
  )
}
