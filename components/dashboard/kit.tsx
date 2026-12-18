"use client"

// Shared building blocks for dashboard pages: one look everywhere (page header, panels, detail rows,
// filter toolbar, stat cards, badges, empty states, tables). Pagination lives in ./pager.

import type { ReactNode } from "react"
import { ChevronDown, Search, X, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"

// ── Buttons ───────────────────────────────────────────────────────────────────

const btnBase = "inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50"
export const btn = {
  primary: cn(btnBase, "bg-[#6366F1] text-white shadow-[0_6px_16px_-8px_rgba(99,102,241,0.8)] hover:bg-indigo-500"),
  secondary: cn(btnBase, "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"),
  ghost: cn(btnBase, "text-slate-600 hover:bg-slate-100"),
  danger: cn(btnBase, "border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"),
  icon: "inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition hover:border-indigo-300 hover:text-[#6366F1] disabled:opacity-50",
}

// ── Page layout ───────────────────────────────────────────────────────────────

export function PageHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        <h1 className="text-[26px] font-bold tracking-tight text-slate-900">{title}</h1>
        {description && <p className="mt-1 text-[14px] text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** A titled block of a page ("Details", "More settings"). */
export function Section({ title, description, right, children, className }: { title: ReactNode; description?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-3", className)}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-bold text-slate-900">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-slate-500">{description}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]", className)}>{children}</div>
}

export function PanelHead({ title, right, icon: Icon, description }: { title: ReactNode; right?: ReactNode; icon?: LucideIcon; description?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-[14px] font-bold text-slate-900">{Icon && <Icon className="h-4 w-4 text-slate-400" />}{title}</h2>
        {description && <p className="mt-0.5 text-[12px] text-slate-500">{description}</p>}
      </div>
      {right && <div className="shrink-0 text-[12px] text-slate-500">{right}</div>}
    </div>
  )
}

/** Big identity row at the top of a settings page: logo/avatar, name, one line, action on the right. */
export function IdentityRow({ media, title, subtitle, action }: { media: ReactNode; title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-50">{media}</div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[17px] font-bold text-slate-900">{title}</p>
        {subtitle && <p className="mt-0.5 text-[13px] text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

// ── Detail rows (settings-style key/value lists) ────────────────────────────────

export function DetailRows({ children, className }: { children: ReactNode; className?: string }) {
  return <Panel className={cn("divide-y divide-slate-100", className)}>{children}</Panel>
}

/** One "label → value → hint/action" row. */
export function DetailRow({ icon: Icon, label, children, hint, action }: { icon?: LucideIcon; label: ReactNode; children?: ReactNode; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex w-full shrink-0 items-center gap-3 sm:w-56">
        {Icon && <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50"><Icon className="h-4 w-4 text-slate-400" /></span>}
        <span className="text-[13px] font-medium text-slate-500">{label}</span>
      </div>
      <div className="min-w-0 flex-1 text-[13px] font-semibold text-slate-900">{children}</div>
      {(hint || action) && (
        <div className="flex shrink-0 items-center gap-3 text-[12px] text-slate-400">{hint}{action}</div>
      )}
    </div>
  )
}

/** Two pairs per row (label | value | label | value), like an info sheet. */
export function DetailGrid({ items }: { items: { icon?: LucideIcon; label: ReactNode; value: ReactNode }[] }) {
  return (
    <Panel>
      {/* -mb-px tucks the last row's bottom border under the panel edge. */}
      <div className="-mb-px grid md:grid-cols-2">
        {items.map((it, i) => (
          <div key={i} className={cn("grid grid-cols-[minmax(0,180px)_1fr] border-b border-slate-100", i % 2 === 0 && "md:border-r")}>
            <div className="flex items-center gap-2.5 border-r border-slate-100 px-5 py-3.5 text-[13px] text-slate-500">
              {it.icon && <it.icon className="h-4 w-4 shrink-0 text-slate-400" />}{it.label}
            </div>
            <div className="flex min-w-0 items-center px-5 py-3.5 text-[13px] font-semibold text-slate-900">{it.value}</div>
          </div>
        ))}
      </div>
    </Panel>
  )
}

/** Option row inside a panel: icon, title + badge, description, control on the right. */
export function OptionRow({ icon: Icon, media, title, badge, description, action, className }: { icon?: LucideIcon; media?: ReactNode; title: ReactNode; badge?: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-4 px-5 py-4", className)}>
      {media ?? (Icon && <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50"><Icon className="h-4 w-4 text-slate-500" /></span>)}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-slate-900">{title}{badge}</p>
        {description && <p className="mt-0.5 text-[12px] text-slate-500">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

// ── Filters ───────────────────────────────────────────────────────────────────

/** Row above a list: search and filters on the left, actions on the right. */
export function Toolbar({ children, right, className }: { children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between", className)}>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  )
}

export function SearchInput({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <div className={cn("relative w-full sm:w-72", className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder}
        className="w-full rounded-full border border-slate-200 bg-white py-2 pl-10 pr-9 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-indigo-300 focus:outline-none focus:ring-4 focus:ring-indigo-50" />
      {value && <button onClick={() => onChange("")} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"><X className="h-3.5 w-3.5" /></button>}
    </div>
  )
}

/** Pill-shaped dropdown filter ("All categories ▾"). Uses a native select, so it works with keyboard and screen readers. */
export function FilterSelect<T extends string>({ value, onChange, options, label, icon: Icon }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; icon?: LucideIcon
}) {
  const current = options.find((o) => o.value === value)
  const active = value !== options[0]?.value
  return (
    <label className={cn("relative inline-flex items-center gap-1.5 rounded-full border bg-white py-2 pl-3.5 pr-8 text-[13px] font-semibold transition",
      active ? "border-indigo-200 bg-indigo-50/60 text-indigo-700" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
      {Icon && <Icon className={cn("h-3.5 w-3.5", active ? "text-indigo-500" : "text-slate-400")} />}
      <span className="max-w-[180px] truncate">{current?.label}</span>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
      <select value={value} onChange={(e) => onChange(e.target.value as T)} aria-label={label} className="absolute inset-0 cursor-pointer opacity-0">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}

/** Segmented control ("Active · Resolved · All"). */
export function Segmented<T extends string>({ value, onChange, options, className }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; count?: number; dot?: string }[]; className?: string
}) {
  return (
    <div role="tablist" className={cn("inline-flex max-w-full overflow-x-auto rounded-full border border-slate-200 bg-slate-50 p-0.5", className)}>
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition",
            value === o.value ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200" : "text-slate-500 hover:text-slate-800")}>
          {o.dot && <span className={cn("h-1.5 w-1.5 rounded-full", o.dot)} />}
          {o.label}
          {o.count !== undefined && <span className={cn("rounded-full px-1.5 text-[11px]", value === o.value ? "bg-slate-100 text-slate-600" : "text-slate-400")}>{o.count.toLocaleString()}</span>}
        </button>
      ))}
    </div>
  )
}

/** Underlined page tabs. */
export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; count?: number }[] }) {
  return (
    <div className="scrollbar-none flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_#e2e8f0]">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)}
          className={cn("shrink-0 border-b-2 px-3.5 py-2.5 text-[13px] font-semibold transition",
            value === o.value ? "border-[#6366F1] text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800")}>
          {o.label}
          {!!o.count && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-[11px] text-slate-500">{o.count.toLocaleString()}</span>}
        </button>
      ))}
    </div>
  )
}

// ── Numbers & status ──────────────────────────────────────────────────────────

export function StatCard({ label, value, sub, icon: Icon, tone = "slate", onClick, active }: {
  label: string; value: ReactNode; sub?: ReactNode; icon: LucideIcon; tone?: "slate" | "indigo" | "amber" | "rose" | "green"; onClick?: () => void; active?: boolean
}) {
  const tones = { slate: "text-slate-400", indigo: "text-indigo-500", amber: "text-amber-500", rose: "text-rose-500", green: "text-emerald-500" }
  const Tag = onClick ? "button" : "div"
  return (
    <Tag onClick={onClick} className={cn("rounded-2xl border bg-white p-4 text-left transition",
      active ? "border-indigo-300 ring-4 ring-indigo-50" : "border-slate-200/80", onClick && "hover:border-slate-300")}>
      <p className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500"><Icon className={cn("h-3.5 w-3.5", tones[tone])} />{label}</p>
      <p className="mt-1.5 text-[22px] font-bold tracking-tight text-slate-900">{value}</p>
      {sub && <p className="mt-0.5 text-[12px] text-slate-500">{sub}</p>}
    </Tag>
  )
}

export type Tone = "green" | "slate" | "amber" | "indigo" | "rose" | "blue" | "violet"
const TONES: Record<Tone, { pill: string; dot: string }> = {
  green: { pill: "bg-emerald-50 text-emerald-700 ring-emerald-200/70", dot: "bg-emerald-500" },
  slate: { pill: "bg-slate-100 text-slate-600 ring-slate-200/70", dot: "bg-slate-400" },
  amber: { pill: "bg-amber-50 text-amber-700 ring-amber-200/70", dot: "bg-amber-500" },
  indigo: { pill: "bg-indigo-50 text-indigo-700 ring-indigo-200/70", dot: "bg-indigo-500" },
  rose: { pill: "bg-rose-50 text-rose-700 ring-rose-200/70", dot: "bg-rose-500" },
  blue: { pill: "bg-sky-50 text-sky-700 ring-sky-200/70", dot: "bg-sky-500" },
  violet: { pill: "bg-violet-50 text-violet-700 ring-violet-200/70", dot: "bg-violet-500" },
}

/** Small status pill. `dot` adds a leading dot ("● Verified"). */
export function Badge({ tone = "slate", dot, children, className }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", TONES[tone].pill, className)}>
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full", TONES[tone].dot)} />}{children}
    </span>
  )
}

export function EmptyState({ icon: Icon, title, body, action, className }: { icon: LucideIcon; title: string; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-start gap-3 px-5 py-8 sm:flex-row sm:items-center", className)}>
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50"><Icon className="h-5 w-5 text-slate-400" /></div>
      <div className="flex-1"><p className="text-[14px] font-semibold text-slate-800">{title}</p>{body && <p className="mt-0.5 text-[13px] text-slate-500">{body}</p>}</div>
      {action}
    </div>
  )
}

/** Initials avatar. */
export function Avatar({ name, className }: { name?: string | null; className?: string }) {
  const initials = (name || "?").trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "?"
  return <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[12px] font-bold text-[#6366F1] ring-1 ring-inset ring-indigo-100", className)}>{initials}</span>
}

// ── Tables ────────────────────────────────────────────────────────────────────

export const table = {
  wrap: "overflow-x-auto",
  table: "w-full border-collapse text-left text-[13px]",
  headRow: "border-b border-slate-100 text-[12px] text-slate-500",
  th: "whitespace-nowrap px-5 py-2.5 font-medium",
  body: "divide-y divide-slate-100/80",
  row: "transition-colors hover:bg-slate-50/70",
  td: "px-5 py-3 align-middle",
}

// ── Export ────────────────────────────────────────────────────────────────────

/** Download rows as a CSV file (opens in Excel / Google Sheets). */
export function downloadCsv(filename: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    let s = v === null || v === undefined ? "" : String(v)
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}` // stop spreadsheet formula injection
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = "﻿" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n")
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
  const a = Object.assign(document.createElement("a"), { href: url, download: filename })
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
