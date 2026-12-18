"use client"

import React, { useEffect, useRef, useState } from "react"
import { ShieldCheck, Loader2, X, ChevronLeft, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"

/** fetch wrapper for /api/admin/*: JSON in/out, sends the user to sign-in if the admin session lapsed. */
export async function adminFetch<T = any>(url: string, init?: RequestInit & { json?: unknown }): Promise<{ ok: boolean; status: number; data: T & { error?: string; code?: string } }> {
  const res = await fetch(url, {
    ...init,
    headers: { ...(init?.json !== undefined ? { "Content-Type": "application/json" } : {}), ...(init?.headers || {}) },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    cache: "no-store",
  })
  const data = await res.json().catch(() => ({}))
  if (res.status === 401 && data?.code !== "STEP_UP" && typeof window !== "undefined") {
    window.location.href = `/admin/login?next=${encodeURIComponent(window.location.pathname)}`
  }
  return { ok: res.ok, status: res.status, data }
}

export function StatCard({ label, value, hint, tone = "slate", icon: Icon }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "slate" | "indigo" | "emerald" | "amber" | "rose"; icon?: React.ElementType }) {
  const tones = { slate: "bg-slate-100 text-slate-600", indigo: "bg-indigo-50 text-indigo-600", emerald: "bg-emerald-50 text-emerald-600", amber: "bg-amber-50 text-amber-600", rose: "bg-rose-50 text-rose-600" }
  return (
    <div className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        {Icon && <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg", tones[tone])}><Icon className="h-4 w-4" /></span>}
      </div>
      <p className="mt-2 text-[26px] font-bold tracking-tight text-slate-900">{value}</p>
      {hint && <p className="mt-0.5 text-[12px] text-slate-500">{hint}</p>}
    </div>
  )
}

export const KYC_META: Record<string, { label: string; cls: string }> = {
  not_submitted: { label: "Not submitted", cls: "bg-slate-100 text-slate-600" },
  draft: { label: "Draft", cls: "bg-slate-100 text-slate-600" },
  pending: { label: "Pending review", cls: "bg-amber-50 text-amber-700 ring-1 ring-amber-200" },
  approved: { label: "Verified", cls: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
  rejected: { label: "Rejected", cls: "bg-rose-50 text-rose-700 ring-1 ring-rose-200" },
  resubmit: { label: "Changes requested", cls: "bg-orange-50 text-orange-700 ring-1 ring-orange-200" },
}

export function Pill({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold", className)}>{children}</span>
}

export function KycPill({ status }: { status: string }) {
  const m = KYC_META[status] || KYC_META.not_submitted
  return <Pill className={m.cls}>{m.label}</Pill>
}

export const npr = (n: unknown) => `Rs. ${Number(n || 0).toLocaleString("en-IN")}`
export const dateFmt = (d?: string | null, withTime = false) =>
  d ? new Date(d).toLocaleString("en-US", { timeZone: "Asia/Kathmandu", dateStyle: "medium", ...(withTime ? { timeStyle: "short" } : {}) }) : "—"
export function daysUntil(d?: string | null) {
  if (!d) return null
  return Math.ceil((new Date(d).getTime() - Date.now()) / 86_400_000)
}

export function Bone({ className }: { className?: string }) {
  return <div className={cn("shimmer rounded-lg", className)} />
}

export function Panel({ title, action, children, className }: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-slate-200/70 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]", className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-[14px] font-bold text-slate-900">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return (
    <div className="flex items-center justify-between px-5 py-3 text-[12px] text-slate-500">
      <span>{total.toLocaleString()} result{total === 1 ? "" : "s"}</span>
      <div className="flex items-center gap-2">
        <button disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page" className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
        <span>Page {page} of {pages}</span>
        <button disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page" className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
      </div>
    </div>
  )
}

export function Dialog({ open, onClose, title, children, width = "max-w-md" }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; width?: string }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cn("page-enter w-full rounded-2xl bg-white shadow-2xl", width)} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h3 className="text-[15px] font-bold text-slate-900">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"><X className="h-4 w-4" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

/**
 * Asks for a fresh 6-digit authenticator code before a sensitive action, then runs it.
 * `action` receives the code and returns an error message (to show) or null on success.
 */
export function StepUpDialog({ open, onClose, title, description, action }: {
  open: boolean; onClose: () => void; title: string; description: string; action: (code: string) => Promise<string | null>
}) {
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (open) { setCode(""); setErr(null); setTimeout(() => ref.current?.focus(), 50) } }, [open])
  const submit = async () => {
    if (!/^\d{6}$/.test(code)) return setErr("Enter the 6-digit code.")
    setBusy(true); setErr(null)
    const e = await action(code)
    setBusy(false)
    if (e) { setErr(e); setCode("") } else onClose()
  }
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} title={title}>
      <form onSubmit={(e) => { e.preventDefault(); submit() }} className="space-y-4">
        <p className="text-[13px] text-slate-600">{description}</p>
        <label className="block">
          <span className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-slate-700"><ShieldCheck className="h-3.5 w-3.5 text-indigo-500" /> Authenticator code</span>
          <input ref={ref} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-center font-mono text-[20px] tracking-[0.5em] focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100" />
        </label>
        {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-600">{err}</p>}
        <button type="submit" disabled={busy || code.length !== 6} className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-[13px] font-bold text-white hover:bg-slate-800 disabled:opacity-50">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Confirm
        </button>
      </form>
    </Dialog>
  )
}

export const inputCls = "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[13px] text-slate-800 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
