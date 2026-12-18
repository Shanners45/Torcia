"use client"

import { ChevronLeft, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"

export const PAGE_SIZE = 10

/** Inclusive row range for Supabase `.range(from, to)`. */
export const pageRange = (page: number, size = PAGE_SIZE) => [(page - 1) * size, page * size - 1] as const

/** PostgREST `or()` filters are comma/paren separated: strip characters that would break them. */
export const safeSearch = (q: string) => q.trim().slice(0, 80).replace(/[%,()*\\]/g, " ")

/** Footer pager used by every dashboard list. Hidden when everything fits on one page. */
export function Pager({ page, total, pageSize = PAGE_SIZE, onPage, className }: {
  page: number; total: number; pageSize?: number; onPage: (p: number) => void; className?: string
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (total <= pageSize) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  const nums = Array.from(new Set([1, page - 1, page, page + 1, pages].filter((n) => n >= 1 && n <= pages))).sort((a, b) => a - b)
  return (
    <nav aria-label="Pagination" className={cn("flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-[12px] text-slate-500", className)}>
      <span><b className="font-semibold text-slate-700">{from}–{to}</b> of {total.toLocaleString()}</span>
      <div className="flex items-center gap-1">
        <button onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page" className="rounded-full border border-slate-200 bg-white p-1.5 hover:bg-slate-50 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
        {nums.map((n, i) => (
          <span key={n} className="flex items-center">
            {i > 0 && n - nums[i - 1] > 1 && <span className="px-1 text-slate-300">…</span>}
            <button onClick={() => onPage(n)} aria-current={n === page ? "page" : undefined}
              className={cn("min-w-[30px] rounded-full px-2 py-1 font-semibold", n === page ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100")}>{n}</button>
          </span>
        ))}
        <button onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label="Next page" className="rounded-full border border-slate-200 bg-white p-1.5 hover:bg-slate-50 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
      </div>
    </nav>
  )
}
