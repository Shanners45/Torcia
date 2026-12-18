"use client"

import { useEffect, useRef, useState } from "react"
import { Loader2, Send } from "lucide-react"
import { cn } from "@/lib/utils"

export type SupportMessage = { id: string; author_type: "merchant" | "torcia"; author_name: string | null; body: string; created_at: string }

const when = (d: string) => new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

/** A support conversation. `side` is who is looking: their own messages sit on the right. */
export function SupportThread({ messages, side, onReply, disabled, placeholder }: {
  messages: SupportMessage[]
  side: "merchant" | "torcia"
  onReply?: (body: string) => Promise<boolean>
  disabled?: string | null
  placeholder?: string
}) {
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }) }, [messages.length])

  const send = async () => {
    if (!text.trim() || !onReply) return
    setBusy(true)
    const ok = await onReply(text.trim())
    setBusy(false)
    if (ok) setText("")
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
        {messages.map((m) => {
          const mine = m.author_type === side
          return (
            <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[85%] rounded-2xl px-4 py-3 text-[13px] leading-relaxed", mine ? "bg-slate-900 text-white" : m.author_type === "torcia" ? "bg-indigo-50 text-slate-800" : "bg-slate-100 text-slate-800")}>
                <div className={cn("mb-1 text-[11px] font-semibold", mine ? "text-slate-300" : "text-slate-500")}>
                  {m.author_type === "torcia" ? (side === "torcia" ? m.author_name || "Torcia" : "Torcia support") : m.author_name || "Merchant"} · {when(m.created_at)}
                </div>
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
              </div>
            </div>
          )
        })}
        <div ref={end} />
      </div>
      {onReply && (
        <div className="border-t border-slate-100 p-4">
          {disabled ? <p className="text-center text-[12px] text-slate-400">{disabled}</p> : (
            <div className="flex items-end gap-2">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={5000}
                onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send() }}
                placeholder={placeholder || "Write a reply…"}
                className="min-h-[44px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[13px] focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100" />
              <button onClick={send} disabled={busy || !text.trim()} aria-label="Send reply"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
