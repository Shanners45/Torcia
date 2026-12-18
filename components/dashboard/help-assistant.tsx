"use client"

import React, { createContext, useContext, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowUp, ChevronRight, CreditCard, LifeBuoy, Loader2, PanelRightClose, PanelRightOpen, Plug, Plus, RotateCcw, Wallet, X, Check } from "lucide-react"
import { useMerchant } from "@/lib/merchant-context"
import { cn } from "@/lib/utils"

/* ── Open/close state shared by the topbar, sidebar and layout ─────────────────────────── */

type Ctx = {
  open: boolean; setOpen: (v: boolean) => void; ask: (q: string) => void
  pending: string | null; clearPending: () => void
  /** Starts a fresh conversation (bumps a counter the panel listens to). */
  newChat: () => void; chatKey: number
  /** Panel width in px on desktop (drag its left edge to change it). */
  width: number; setWidth: (w: number) => void; resizing: boolean; setResizing: (v: boolean) => void
}
export const HELP_MIN_W = 320
export const HELP_DEFAULT_W = 400
const HELP_MAX_W = 760
const WIDTH_KEY = "torcia:help-width"
const clampWidth = (w: number) => Math.round(Math.min(Math.max(w, HELP_MIN_W), typeof window === "undefined" ? HELP_MAX_W : Math.min(HELP_MAX_W, window.innerWidth * 0.6)))
const AssistantCtx = createContext<Ctx>({ open: false, setOpen: () => {}, ask: () => {}, pending: null, clearPending: () => {}, newChat: () => {}, chatKey: 0, width: HELP_DEFAULT_W, setWidth: () => {}, resizing: false, setResizing: () => {} })
export const useAssistant = () => useContext(AssistantCtx)
const OPEN_KEY = "torcia:help-open"

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpenState] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [chatKey, setChatKey] = useState(0)
  const [width, setWidthState] = useState(HELP_DEFAULT_W)
  const [resizing, setResizing] = useState(false)
  useEffect(() => {
    if (localStorage.getItem(OPEN_KEY) === "1" && window.innerWidth >= 1280) setOpenState(true)
    const saved = Number(localStorage.getItem(WIDTH_KEY))
    if (saved) setWidthState(clampWidth(saved))
  }, [])
  const setWidth = (w: number) => { const v = clampWidth(w); setWidthState(v); localStorage.setItem(WIDTH_KEY, String(v)) }
  const setOpen = (v: boolean) => { setOpenState(v); localStorage.setItem(OPEN_KEY, v ? "1" : "0") }
  const ask = (q: string) => { setPending(q); setOpen(true) }
  const newChat = () => { setChatKey((k) => k + 1); setOpen(true) }
  // Ctrl+J (Cmd+J on Mac) opens and closes Torcia AI from anywhere in the dashboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault()
        setOpenState((v) => { localStorage.setItem(OPEN_KEY, v ? "0" : "1"); return !v })
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  return <AssistantCtx.Provider value={{ open, setOpen, ask, pending, clearPending: () => setPending(null), newChat, chatKey, width, setWidth, resizing, setResizing }}>{children}</AssistantCtx.Provider>
}

export function TorciaMark({ className }: { className?: string }) {
  return <img src="/torcia-icon.png" alt="" className={cn("object-contain", className)} />
}

/* ── Right-edge rail (desktop) ─────────────────────────────────────────────────────────── */

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

/** A slim vertical bar on the right edge: opens Torcia AI, starts a new chat, reaches the Torcia team. */
export function AssistantRail() {
  const { open, setOpen, newChat } = useAssistant()
  const [mac, setMac] = useState(false)
  useEffect(() => setMac(isMac()), [])
  const railBtn = "flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
  return (
    <div className="fixed bottom-0 right-0 top-0 z-[45] hidden w-12 flex-col items-center border-l border-slate-200 bg-white py-3 lg:flex">
      <button onClick={() => setOpen(!open)} aria-pressed={open} aria-label="Ask Torcia AI" title={`Ask Torcia AI (${mac ? "⌘" : "Ctrl"} J)`}
        className="group flex flex-col items-center gap-3 rounded-xl px-1.5 pb-2.5 pt-1.5 transition hover:bg-indigo-50/70">
        <span className={cn("flex h-8 w-8 items-center justify-center rounded-full ring-1 ring-inset transition", open ? "bg-[#6366F1] ring-[#6366F1]" : "bg-indigo-50 ring-indigo-100 group-hover:ring-indigo-200")}>
          <TorciaMark className={cn("h-[18px] w-[18px]", open && "brightness-0 invert")} />
        </span>
        <span className={cn("text-[12px] font-medium tracking-wide [writing-mode:vertical-rl]", open ? "text-[#4F46E5]" : "text-slate-500 group-hover:text-slate-800")}>Ask Torcia AI</span>
      </button>
      <kbd className="mt-1 rounded-md border border-slate-200 px-1 py-0.5 font-sans text-[10px] leading-none text-slate-400">{mac ? "⌘J" : "Ctrl J"}</kbd>
      <div className="mt-auto flex flex-col items-center gap-1">
        <button onClick={newChat} aria-label="New chat" title="New chat" className={railBtn}><Plus className="h-4 w-4" /></button>
        <Link href="/dashboard/support" aria-label="Help & support" title="Help & support" className={railBtn}><LifeBuoy className="h-4 w-4" /></Link>
        <button onClick={() => setOpen(!open)} aria-label={open ? "Close panel" : "Open panel"} title={open ? "Close panel" : "Open panel"} className={railBtn}>
          {open ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
        </button>
      </div>
    </div>
  )
}

/* ── Panel ─────────────────────────────────────────────────────────────────────────────── */

type Msg = { role: "user" | "assistant"; content: string; handoff?: boolean; ticketId?: string }

/** Starter questions that fit the page the merchant is looking at. */
function suggestionsFor(path: string): string[] {
  if (path.startsWith("/dashboard/payment-setup")) return ["What's the difference between my own QR and automatic QR?", "Why do I need verification?", "What fee do I pay on automatic QR?"]
  if (path.startsWith("/dashboard/billing")) return ["What happens when my plan ends?", "Which plan fits my store?", "How do I pay my payment fees?"]
  if (path.startsWith("/dashboard/channels")) return ["How do I connect WhatsApp?", "How many channels can I connect?", "Why does a channel say reconnect?"]
  if (path.startsWith("/dashboard/broadcast")) return ["How do I send my first broadcast?", "Why was my campaign rejected?", "Who receives a broadcast?"]
  if (path.startsWith("/dashboard/orders")) return ["How do customers get order updates?", "How do I mark an order as shipped?", "Can I export my orders?"]
  if (path.startsWith("/dashboard/products") || path.startsWith("/dashboard/gift-codes")) return ["How does Torcia AI use my products?", "How do gift codes get delivered?", "What's my product limit?"]
  if (path.startsWith("/dashboard/ai-settings") || path.startsWith("/dashboard/automations")) return ["How can I make Torcia AI answer better?", "When does Torcia AI hand a chat to my team?", "How many AI replies do I have left?"]
  if (path.startsWith("/dashboard/team")) return ["What can an order manager see?", "How do I add a team member?", "How many seats does my plan have?"]
  return ["How do I get started?", "How many AI replies do I have left?", "How do customers pay?"]
}

const QUICK_LINKS = [
  { href: "/dashboard/channels", label: "Connect a channel", icon: Plug },
  { href: "/dashboard/payment-setup", label: "Set up payments", icon: Wallet },
  { href: "/dashboard/billing", label: "Plans and billing", icon: CreditCard },
  { href: "/dashboard/support", label: "Message the Torcia team", icon: LifeBuoy },
]

/** Tiny, safe renderer: paragraphs, bullet/numbered lists, **bold** and links to dashboard pages only. */
function Rich({ text, onNavigate }: { text: string; onNavigate: () => void }) {
  const inline = (s: string, key: string) => {
    const parts: React.ReactNode[] = []
    const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((\/[^)\s]*)\)/g
    let last = 0, m: RegExpExecArray | null, i = 0
    while ((m = re.exec(s))) {
      if (m.index > last) parts.push(s.slice(last, m.index))
      if (m[1]) parts.push(<strong key={`${key}-${i++}`} className="font-semibold text-slate-900">{m[1]}</strong>)
      else if (m[3]?.startsWith("/dashboard")) parts.push(<Link key={`${key}-${i++}`} href={m[3]} onClick={onNavigate} className="font-medium text-[#6366F1] underline decoration-indigo-200 underline-offset-2 hover:decoration-[#6366F1]">{m[2]}</Link>)
      else parts.push(m[2])
      last = m.index + m[0].length
    }
    if (last < s.length) parts.push(s.slice(last))
    return parts
  }
  const blocks: React.ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const flush = () => {
    if (!list) return
    const L = list.ordered ? "ol" : "ul"
    blocks.push(<L key={`l${blocks.length}`} className={cn("space-y-1 pl-5", list.ordered ? "list-decimal" : "list-disc")}>{list.items.map((it, i) => <li key={i}>{inline(it, `li${blocks.length}-${i}`)}</li>)}</L>)
    list = null
  }
  text.split("\n").forEach((raw) => {
    const line = raw.replace(/^#+\s*/, "").trimEnd()
    const ul = line.match(/^\s*[-*•]\s+(.*)/)
    const ol = line.match(/^\s*\d+[.)]\s+(.*)/)
    if (ul || ol) {
      const ordered = !!ol
      if (!list || list.ordered !== ordered) { flush(); list = { ordered, items: [] } }
      list.items.push((ul || ol)![1])
    } else if (line.trim()) { flush(); blocks.push(<p key={`p${blocks.length}`}>{inline(line, `p${blocks.length}`)}</p>) }
    else flush()
  })
  flush()
  return <div className="space-y-2">{blocks}</div>
}

export function HelpPanel() {
  const { open, setOpen, pending, clearPending, chatKey, width, setWidth, resizing, setResizing } = useAssistant()

  // Drag the left edge to resize (desktop). The page beside it shrinks to match.
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault()
    setResizing(true)
    const move = (ev: PointerEvent) => setWidth(window.innerWidth - 48 - ev.clientX)
    const up = () => {
      setResizing(false)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
    }
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }
  const { merchant, user } = useMerchant()
  const pathname = usePathname()
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ticketBusy, setTicketBusy] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const storeKey = merchant ? `torcia:help-chat:${merchant.id}` : null

  // Keep the conversation for this browser tab.
  useEffect(() => {
    if (!storeKey) return
    try { setMessages(JSON.parse(sessionStorage.getItem(storeKey) || "[]")) } catch { setMessages([]) }
  }, [storeKey])
  useEffect(() => { if (storeKey) sessionStorage.setItem(storeKey, JSON.stringify(messages.slice(-30))) }, [messages, storeKey])
  useEffect(() => { if (chatKey) { setMessages([]); setError(null); setInput("") } }, [chatKey])
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }) }, [messages, busy])
  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 150) }, [open])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false) }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, setOpen])

  const send = async (text: string) => {
    const q = text.trim().slice(0, 2000)
    if (!q || busy) return
    const next: Msg[] = [...messages, { role: "user", content: q }]
    setMessages(next)
    setInput("")
    setError(null)
    setBusy(true)
    try {
      const res = await fetch("/api/assistant", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: pathname, messages: next.slice(-12).map(({ role, content }) => ({ role, content })) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(res.status === 429 ? "You've asked a lot in a short time. Try again in a few minutes." : data.error || "Torcia AI couldn't answer. Try again.")
      setMessages((m) => [...m, { role: "assistant", content: data.reply, handoff: !!data.handoff }])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // A question sent from elsewhere (sidebar, empty states).
  useEffect(() => {
    if (open && pending && merchant) { send(pending); clearPending() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pending, merchant])

  const openTicket = async (index: number) => {
    const firstQ = messages.find((m) => m.role === "user")?.content || "Question from Torcia AI help"
    const transcript = messages.slice(0, index + 1).map((m) => `${m.role === "user" ? "Me" : "Torcia AI"}: ${m.content}`).join("\n\n")
    setTicketBusy(true)
    try {
      const res = await fetch("/api/support", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: firstQ.slice(0, 150), category: "other", body: `Sent from Torcia AI help (page: ${pathname}).\n\n${transcript}`.slice(0, 5000) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Couldn't send it to support.")
      setMessages((m) => m.map((x, i) => (i === index ? { ...x, ticketId: data.id } : x)))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setTicketBusy(false)
    }
  }

  const firstName = (user?.user_metadata?.full_name as string | undefined)?.split(" ")[0] || merchant?.business_name || "there"
  const closeOnMobile = () => { if (window.innerWidth < 1280) setOpen(false) }

  return (
    <>
      {/* Dim the page on smaller screens, where the panel covers it. */}
      <div onClick={() => setOpen(false)} aria-hidden
        className={cn("fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[1px] transition-opacity xl:hidden", open ? "opacity-100" : "pointer-events-none opacity-0")} />
      <aside aria-label="Torcia AI help" aria-hidden={!open} style={{ "--help-w": `${width}px` } as React.CSSProperties}
        className={cn("fixed bottom-0 right-0 top-0 z-50 flex w-full max-w-[400px] flex-col border-l border-slate-200 bg-white shadow-2xl shadow-slate-900/10 lg:right-12 lg:w-[var(--help-w)] lg:max-w-none xl:shadow-none",
          !resizing && "transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]",
          open ? "translate-x-0" : "pointer-events-none translate-x-full lg:translate-x-[calc(100%+3rem)]")}>
        {/* Resize handle (desktop) */}
        <div role="separator" aria-orientation="vertical" aria-label="Resize Torcia AI panel" aria-valuenow={width} aria-valuemin={HELP_MIN_W} tabIndex={0}
          title="Drag to resize · double-click to reset"
          onPointerDown={startResize} onDoubleClick={() => setWidth(HELP_DEFAULT_W)}
          onKeyDown={(e) => { if (e.key === "ArrowLeft") setWidth(width + 24); if (e.key === "ArrowRight") setWidth(width - 24) }}
          className="group absolute -left-1 bottom-0 top-0 z-10 hidden w-2 cursor-col-resize lg:block focus:outline-none">
          <span className={cn("absolute left-[3px] top-0 h-full w-[2px] transition-colors", resizing ? "bg-[#6366F1]" : "bg-transparent group-hover:bg-indigo-300 group-focus-visible:bg-indigo-400")} />
          <span className={cn("absolute left-[-3px] top-1/2 h-10 w-2.5 -translate-y-1/2 rounded-full border border-slate-200 bg-white shadow-sm transition-opacity", resizing ? "opacity-100" : "opacity-0 group-hover:opacity-100")} />
        </div>

        {/* Header */}
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-100 px-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 ring-1 ring-inset ring-indigo-100"><TorciaMark className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-slate-900">Torcia AI</p>
            <p className="truncate text-[12px] text-slate-500">Help with your store and dashboard</p>
          </div>
          {messages.length > 0 && (
            <button onClick={() => { setMessages([]); setError(null) }} title="New chat" aria-label="New chat"
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><RotateCcw className="h-4 w-4" /></button>
          )}
          <button onClick={() => setOpen(false)} title="Close (Esc)" aria-label="Close help"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X className="h-4 w-4" /></button>
        </div>

        {/* Conversation */}
        <div ref={scroller} className="flex-1 overflow-y-auto px-4 py-5">
          {messages.length === 0 ? (
            <div className="space-y-6">
              <div>
                <p className="text-[20px] font-semibold tracking-tight text-slate-900">Hi {firstName}, how can I help?</p>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-500">Ask about setup, plans, payments, channels or anything in your dashboard. I know your plan and what's connected.</p>
              </div>
              <div className="space-y-2">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Suggested</p>
                {suggestionsFor(pathname).map((s) => (
                  <button key={s} onClick={() => send(s)}
                    className="flex w-full items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-left text-[13px] text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50/40">
                    <span className="flex-1">{s}</span><ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                  </button>
                ))}
              </div>
              <div className="space-y-1">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">Quick links</p>
                <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                  {QUICK_LINKS.map((l) => (
                    <Link key={l.href} href={l.href} onClick={closeOnMobile} className="flex items-center gap-3 px-3.5 py-2.5 text-[13px] text-slate-700 transition hover:bg-slate-50">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200"><l.icon className="h-3.5 w-3.5 text-slate-500" /></span>
                      <span className="flex-1">{l.label}</span><ChevronRight className="h-4 w-4 text-slate-300" />
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((m, i) => m.role === "user" ? (
                <div key={i} className="flex justify-end">
                  <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#6366F1] px-3.5 py-2.5 text-[13px] leading-relaxed text-white">{m.content}</div>
                </div>
              ) : (
                <div key={i} className="flex gap-2.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 ring-1 ring-inset ring-indigo-100"><TorciaMark className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1 text-[13px] leading-relaxed text-slate-700">
                    <Rich text={m.content} onNavigate={closeOnMobile} />
                    {m.handoff && (
                      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                        {m.ticketId ? (
                          <p className="flex items-center gap-2 text-[12px] text-slate-600"><Check className="h-4 w-4 text-emerald-500" /> Sent to the Torcia team.
                            <Link href={`/dashboard/support?t=${m.ticketId}`} onClick={closeOnMobile} className="font-medium text-[#6366F1] hover:underline">View ticket</Link></p>
                        ) : (
                          <>
                            <p className="text-[12px] text-slate-600">Want a person from the Torcia team to look at this? They'll get this conversation.</p>
                            <button onClick={() => openTicket(i)} disabled={ticketBusy}
                              className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3.5 py-1.5 text-[12px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50">
                              {ticketBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LifeBuoy className="h-3.5 w-3.5" />} Send to Torcia support
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {busy && (
                <div className="flex gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 ring-1 ring-inset ring-indigo-100"><TorciaMark className="h-4 w-4" /></span>
                  <span className="flex items-center gap-1 py-2" aria-label="Torcia AI is typing">
                    {[0, 150, 300].map((d) => <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-300" style={{ animationDelay: `${d}ms` }} />)}
                  </span>
                </div>
              )}
            </div>
          )}
          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12px] text-rose-700">
              <p>{error}</p>
              <Link href="/dashboard/support" onClick={closeOnMobile} className="mt-1 inline-flex items-center gap-1 font-semibold text-rose-700 underline underline-offset-2">Message the Torcia team instead</Link>
            </div>
          )}
        </div>

        {/* Composer */}
        <form onSubmit={(e) => { e.preventDefault(); send(input) }} className="shrink-0 border-t border-slate-100 p-3">
          <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 transition focus-within:border-indigo-300 focus-within:ring-4 focus-within:ring-indigo-50">
            <textarea ref={inputRef} value={input} rows={1} maxLength={2000} placeholder="Ask Torcia AI…"
              onChange={(e) => { setInput(e.target.value); e.target.style.height = "auto"; e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px` }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input) } }}
              className="max-h-[140px] flex-1 resize-none bg-transparent py-1 text-[13px] text-slate-800 outline-none placeholder:text-slate-400" />
            <button type="submit" disabled={busy || !input.trim()} aria-label="Send"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#6366F1] text-white transition hover:bg-indigo-600 disabled:bg-slate-200 disabled:text-slate-400">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
            </button>
          </div>
          <p className="mt-2 px-1 text-[11px] text-slate-400">Torcia AI can make mistakes. It can't see your customers' chats or change settings.</p>
        </form>
      </aside>
    </>
  )
}
