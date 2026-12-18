import { cn } from "@/lib/utils"

/** Shimmering placeholder block. */
export function Bone({ className }: { className?: string }) {
  return <div aria-hidden className={cn("shimmer rounded-lg", className)} />
}

export function PageHeaderSkeleton({ actions = true }: { actions?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-2">
        <Bone className="h-7 w-48" />
        <Bone className="h-4 w-72" />
      </div>
      {actions && <Bone className="h-10 w-72 rounded-xl" />}
    </div>
  )
}

export function StatCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-2xl border border-slate-100 bg-white p-5 shadow-[0_8px_30px_rgb(0,0,0,0.03)]">
          <Bone className="mb-4 h-4 w-24" />
          <Bone className="mb-2 h-7 w-20" />
          <Bone className="h-3 w-28" />
        </div>
      ))}
    </div>
  )
}

export function ListSkeleton({ rows = 6, withImage = true }: { rows?: number; withImage?: boolean }) {
  return (
    <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-100 bg-white">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 p-4">
          {withImage && <Bone className="h-14 w-14 shrink-0 rounded-xl" />}
          <div className="flex-1 space-y-2">
            <Bone className="h-4 w-1/3" />
            <Bone className="h-3 w-1/2" />
          </div>
          <Bone className="h-6 w-24 rounded-full" />
          <Bone className="h-5 w-20" />
        </div>
      ))}
    </div>
  )
}

export function TableSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white">
      <div className="flex gap-6 border-b border-slate-100 bg-slate-50/60 px-6 py-4">
        {Array.from({ length: cols }).map((_, i) => <Bone key={i} className="h-3 flex-1" />)}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-6 border-b border-slate-50 px-6 py-5 last:border-0">
          {Array.from({ length: cols }).map((_, c) => <Bone key={c} className={cn("h-4 flex-1", c === 0 && "max-w-[90px]")} />)}
        </div>
      ))}
    </div>
  )
}

export function CardGridSkeleton({ cards = 6, cols = 3 }: { cards?: number; cols?: number }) {
  return (
    <div className="grid gap-5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {Array.from({ length: cards }).map((_, i) => (
        <div key={i} className="rounded-2xl border border-slate-100 bg-white p-5">
          <Bone className="mb-4 h-36 w-full rounded-xl" />
          <Bone className="mb-2 h-4 w-2/3" />
          <Bone className="h-3 w-1/3" />
        </div>
      ))}
    </div>
  )
}

export function InboxSkeleton() {
  return (
    <div className="flex h-[calc(100dvh-7rem)] gap-4">
      <div className="w-[220px] space-y-3 rounded-[24px] border border-slate-100 bg-white p-4">
        {Array.from({ length: 7 }).map((_, i) => <Bone key={i} className="h-9 w-full rounded-2xl" />)}
      </div>
      <div className="w-[320px] space-y-1 rounded-[24px] border border-slate-100 bg-white p-4">
        <Bone className="mb-4 h-8 w-full rounded-xl" />
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 py-3">
            <Bone className="h-10 w-10 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2"><Bone className="h-3.5 w-2/3" /><Bone className="h-3 w-full" /></div>
          </div>
        ))}
      </div>
      <div className="flex flex-1 flex-col justify-end gap-4 rounded-[24px] border border-slate-100 bg-white p-6">
        <Bone className="h-14 w-1/2 rounded-3xl" />
        <Bone className="ml-auto h-14 w-2/5 rounded-3xl" />
        <Bone className="h-20 w-3/5 rounded-3xl" />
        <Bone className="mt-4 h-12 w-full rounded-2xl" />
      </div>
    </div>
  )
}

/** Generic dashboard page skeleton (used by app/dashboard/loading.tsx). */
export function DashboardPageSkeleton() {
  return (
    <div className="space-y-6">
      <PageHeaderSkeleton />
      <StatCardsSkeleton />
      <ListSkeleton rows={5} />
    </div>
  )
}
