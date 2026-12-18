"use client"

// Content sections for the marketing pages (inbox, payments, broadcasts, Torcia AI, help),
// built in the site's existing style: bold slate headings, slate-50 rounded-3xl cards,
// coloured icon tiles and the dark indigo gradient panel.
import Link from "next/link"
import { useEffect, useState, type ElementType, type ReactNode } from "react"
import { ArrowRight, Bell, Check, ChevronDown, MessageSquareX, Package, QrCode, Sparkles } from "lucide-react"
import { cn } from "@/lib/utils"
import { Reveal, WordReveal, useInView } from "./reveal"

function Heading({ title, sub, eyebrow }: { title: ReactNode; sub?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mx-auto mb-10 max-w-3xl text-center sm:mb-14">
      {eyebrow && <Reveal><h2 className="mb-3 text-sm font-bold uppercase tracking-widest text-indigo-600">{eyebrow}</h2></Reveal>}
      {typeof title === "string"
        ? <WordReveal text={title} delay={80} className="mb-4 text-[28px] font-bold leading-tight text-slate-900 sm:text-3xl md:text-4xl" />
        : <Reveal delay={80}><h3 className="mb-4 text-[28px] font-bold leading-tight text-slate-900 sm:text-3xl md:text-4xl">{title}</h3></Reveal>}
      {sub && <Reveal delay={260}><p className="mx-auto max-w-2xl text-base text-slate-600 sm:text-lg">{sub}</p></Reveal>}
    </div>
  )
}

/* ── Without vs with Torcia ─────────────────────────────────────────────────────── */

const CHAOS = [
  { who: "WhatsApp", t: "price kati ho?", ago: "2h" },
  { who: "Instagram", t: "Size M cha?", ago: "2h" },
  { who: "WhatsApp", t: "COD huncha?", ago: "3h" },
  { who: "Messenger", t: "hello?? anyone there", ago: "4h" },
  { who: "Instagram", t: "delivery charge kati?", ago: "5h" },
  { who: "WhatsApp", t: "payment garisake, check garnus", ago: "6h" },
  { who: "Instagram", t: "nevermind, bought elsewhere", ago: "7h" },
]

export function BeforeAfterBlock() {
  const [on, setOn] = useState(true)
  return (
    <section className="mx-auto mb-20 max-w-6xl px-4 sm:mb-32 sm:px-6">
      <Heading eyebrow="Why Torcia" title="The same questions, all day, on every app"
        sub="Price? Size? Delivery? COD? Every unanswered hour is a customer who buys somewhere else. Torcia answers instantly, the way you would." />
      <Reveal className="mx-auto mb-10 flex w-fit rounded-full border border-slate-200 bg-slate-50 p-1.5">
        {[{ v: false, l: "Without Torcia" }, { v: true, l: "With Torcia" }].map((o) => (
          <button key={o.l} onClick={() => setOn(o.v)} className={cn("rounded-full px-4 py-2.5 sm:px-6 text-sm font-semibold transition-all duration-300", on === o.v ? "bg-slate-900 text-white shadow-lg" : "text-slate-500 hover:text-slate-800")}>{o.l}</button>
        ))}
      </Reveal>
      {/* Phones/tablets: the toggle swaps the one card in place. Laptops: both side by side. */}
      <div className="grid gap-8 lg:grid-cols-2">
        <div className={cn(on ? "hidden lg:block" : "focus-in lg:animate-none")}>
        <Reveal className={cn("h-full rounded-3xl border p-5 transition-all duration-500 sm:p-8", on ? "border-slate-100 bg-slate-50 opacity-50 lg:scale-[.97]" : "border-rose-100 bg-rose-50/50 shadow-xl")}>
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-rose-100"><MessageSquareX className="h-6 w-6 text-rose-600" /></div>
            <div><h4 className="text-xl font-bold text-slate-900">7 unread on 4 apps</h4><p className="text-sm text-slate-500">…and you&apos;re at dinner</p></div>
          </div>
          <ul className="space-y-2.5">
            {CHAOS.map((c, i) => (
              <li key={i} className="flex items-center gap-3 rounded-2xl bg-white px-3 py-3 sm:px-4 shadow-sm ring-1 ring-slate-100">
                <span className="w-[72px] shrink-0 text-xs font-semibold text-slate-400 sm:w-20">{c.who}</span>
                <span className={cn("min-w-0 flex-1 break-words text-sm", i === CHAOS.length - 1 ? "font-semibold text-rose-600" : "text-slate-700")}>{c.t}</span>
                <span className="text-xs text-slate-400">{c.ago}</span>
              </li>
            ))}
          </ul>
        </Reveal>
        </div>
        <div className={cn(!on ? "hidden lg:block" : "focus-in lg:animate-none")}>
        <Reveal delay={120} className={cn("h-full rounded-3xl border p-5 transition-all duration-500 sm:p-8", on ? "border-indigo-100 bg-gradient-to-b from-indigo-50 to-white shadow-xl" : "border-slate-100 bg-slate-50 opacity-50 lg:scale-[.97]")}>
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-100"><img src="/torcia-icon.png" alt="" className="h-6 w-6 object-contain" /></div>
            <div><h4 className="text-xl font-bold text-slate-900">All answered in seconds</h4><p className="text-sm text-slate-500">3 orders placed while you ate</p></div>
          </div>
          <div className="space-y-3">
            <div className="max-w-[85%] rounded-2xl rounded-tl-none bg-slate-100 p-3 text-sm text-slate-700">price kati ho? Size M cha? COD huncha?</div>
            <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-none bg-indigo-600 p-3 text-sm text-white shadow-md">Rs. 2,450 ho, size M stock ma cha ✓ Cash on delivery pani milcha. Kathmandu bhitra free delivery, 1–2 din. Order garum?</div>
            <div className="max-w-[85%] rounded-2xl rounded-tl-none bg-slate-100 p-3 text-sm text-slate-700">Garnus!</div>
            <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-none bg-indigo-600 p-3 text-sm text-white shadow-md">Order #1042 confirmed. Delivery bholi samma 📦</div>
          </div>
          <div className="mt-6 grid gap-2 sm:grid-cols-2">
            {["Replies in the customer's language", "Prices & stock from your catalog", "Payments verified automatically", "Hands over to you when unsure"].map((t) => (
              <div key={t} className="flex items-center gap-2 text-sm font-medium text-slate-700"><Check className="h-4 w-4 text-emerald-500" />{t}</div>
            ))}
          </div>
        </Reveal>
        </div>
      </div>
    </section>
  )
}

/* ── Numbered steps with a connecting line that draws in ─────────────────────────── */

export function StepsBlock({ eyebrow, title, sub, steps, color = "text-indigo-600", bg = "bg-indigo-50" }: {
  eyebrow?: string; title: ReactNode; sub?: ReactNode; steps: { icon: ElementType; t: string; d: string }[]; color?: string; bg?: string
}) {
  const [ref, inView] = useInView<HTMLDivElement>()
  return (
    <section className="mx-auto mb-20 max-w-6xl px-4 sm:mb-32 sm:px-6">
      <Heading eyebrow={eyebrow} title={title} sub={sub} />
      <div ref={ref} className={cn("relative grid gap-10 sm:gap-8", steps.length === 3 ? "md:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-4")}>
        <div aria-hidden className={cn("absolute top-8 hidden h-0.5 bg-slate-100", steps.length === 3 ? "left-[16.6%] right-[16.6%] md:block" : "left-[12.5%] right-[12.5%] lg:block")}>
          <div className="h-full origin-left bg-gradient-to-r from-indigo-500 to-purple-500 transition-transform duration-[1600ms] ease-out" style={{ transform: inView ? "scaleX(1)" : "scaleX(0)" }} />
        </div>
        {steps.map((s, i) => (
          <Reveal key={s.t} delay={i * 160} className="relative text-center">
            <div className={cn("relative z-10 mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border-4 border-white shadow-lg", bg)}><s.icon className={cn("h-7 w-7", color)} /></div>
            <p className="mt-4 text-xs font-bold uppercase tracking-widest text-slate-400">Step {i + 1}</p>
            <h4 className="mt-1 text-xl font-bold text-slate-900">{s.t}</h4>
            <p className="mx-auto mt-2 max-w-xs leading-relaxed text-slate-600">{s.d}</p>
          </Reveal>
        ))}
      </div>
    </section>
  )
}

/* ── Card grid (industries, trust, etc.) ────────────────────────────────────────── */

export function CardGridBlock({ eyebrow, title, sub, items, cols = 3 }: {
  eyebrow?: string; title: ReactNode; sub?: ReactNode; cols?: 2 | 3 | 4
  items: { icon: ElementType; title: string; desc: string; color: string; bg: string }[]
}) {
  return (
    <section className="mx-auto mb-20 max-w-6xl px-4 sm:mb-32 sm:px-6">
      <Heading eyebrow={eyebrow} title={title} sub={sub} />
      <div className={cn("grid gap-4 sm:grid-cols-2", cols === 3 && "lg:grid-cols-3", cols === 4 && "lg:grid-cols-4")}>
        {items.map((f, i) => (
          <Reveal key={f.title} spotlight delay={(i % cols) * 70} className={cn("group relative overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-b to-white p-6 transition duration-300 hover:-translate-y-1 hover:border-indigo-200 hover:shadow-xl hover:shadow-indigo-900/5", f.bg)}>
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 transition group-hover:rotate-3 group-hover:scale-110"><f.icon className={cn("h-5 w-5", f.color)} /></span>
            <h4 className="mt-5 text-[17px] font-semibold text-slate-900">{f.title}</h4>
            <p className="mt-2 text-[14px] leading-relaxed text-slate-500">{f.desc}</p>
          </Reveal>
        ))}
      </div>
    </section>
  )
}

/* ── Journey tabs (auto-advancing) in the site's dark gradient panel ─────────────── */

const JOURNEY_MS = 6500
export function JourneyBlock() {
  const tabs = [
    { k: "Answer", t: "Every chat answered, on every channel", d: "WhatsApp, Instagram, Messenger and email land in one inbox. Torcia AI replies in seconds, in the customer's language, from your products, prices, stock and policies.", p: ["One inbox for all channels", "Understands Romanized Nepali, Hindi and English", "Reads product photos customers send"] },
    { k: "Sell", t: "From question to order, inside the chat", d: "When a customer is ready, Torcia AI confirms the item, size and address and creates the order for you. No forms, no website needed.", p: ["Orders created from the conversation", "Stock checked before confirming", "Cash on delivery when you allow it"] },
    { k: "Get paid", t: "A payment QR, verified automatically", d: "Torcia sends a QR for the exact amount, verifies the payment automatically in real time and marks the order paid. No manual checking.", p: ["Exact-amount QR in the chat", "Real-time automatic verification", "Invoice sent automatically"] },
    { k: "Follow up", t: "Customers kept in the loop", d: "Automations for the moments that matter, like order updates, away replies and reminders, so customers stop asking where their order is.", p: ["Order status updates", "Away replies and welcome messages", "Tickets for anything unusual"] },
    { k: "Grow", t: "Bring customers back and sell more", d: "Every customer becomes a contact with their orders and chats. Send broadcasts and offers to the right people and see what sells.", p: ["Customer profiles with order history", "Broadcasts and gift codes", "Revenue and AI performance reports"] },
  ]
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const [ref, inView] = useInView<HTMLDivElement>(false)
  useEffect(() => {
    if (paused || !inView) return
    const t = setTimeout(() => setI((x) => (x + 1) % tabs.length), JOURNEY_MS)
    return () => clearTimeout(t)
  }, [i, paused, inView, tabs.length])
  const j = tabs[i]
  return (
    <section className="mx-auto mb-20 max-w-6xl px-4 sm:mb-32 sm:px-6">
      <div ref={ref} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-indigo-900 via-blue-900 to-slate-900 p-5 shadow-2xl sm:rounded-[3rem] sm:p-12 lg:p-16">
        <div className="absolute right-0 top-0 h-[500px] w-[500px] -translate-y-1/2 translate-x-1/3 rounded-full bg-blue-500/20 blur-[80px]" />
        <div className="relative z-10">
          <Reveal className="mx-auto mb-10 max-w-2xl text-center">
            <h3 className="mb-4 text-[26px] font-bold leading-tight text-white sm:text-3xl md:text-4xl">From &ldquo;hi&rdquo; to &ldquo;paid&rdquo; without typing a word</h3>
            <p className="text-base text-blue-100 sm:text-lg">Torcia covers every step a sale goes through in the DMs. You watch, and take over whenever you like.</p>
          </Reveal>
          <div className="mx-auto mb-10 flex max-w-3xl flex-wrap justify-center gap-1 rounded-[1.5rem] bg-white/10 p-1.5 sm:mb-12 sm:flex-nowrap sm:rounded-full">
            {tabs.map((x, k) => (
              <button key={x.k} onClick={() => setI(k)} className={cn("relative flex-1 basis-[30%] overflow-hidden rounded-full px-3 py-2.5 text-sm font-semibold transition-all sm:basis-0 sm:px-4", k === i ? "bg-white text-indigo-900 shadow-lg" : "text-blue-100 hover:text-white")}>
                {x.k}
                {k === i && !paused && inView && <span key={`p${i}`} className="absolute bottom-0 left-0 h-0.5 w-full origin-left bg-indigo-500" style={{ animation: `journey-progress ${JOURNEY_MS}ms linear forwards` }} />}
              </button>
            ))}
          </div>
          <div key={i} className="focus-in grid items-center gap-8 lg:gap-12 lg:grid-cols-2">
            <div>
              <h4 className="mb-4 text-xl font-bold text-white sm:text-2xl md:text-3xl">{j.t}</h4>
              <p className="mb-8 text-base leading-relaxed text-blue-100 sm:text-lg">{j.d}</p>
              <div className="space-y-4">
                {j.p.map((b) => (
                  <div key={b} className="flex items-center gap-3"><div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-500/20"><Check className="h-4 w-4 text-blue-300" /></div><span className="font-medium text-white">{b}</span></div>
                ))}
              </div>
              <Link href="/auth/signup" className="mt-10 inline-block rounded-full bg-white px-8 py-4 font-bold text-indigo-900 transition-colors hover:bg-blue-50">Try it free</Link>
            </div>
            <JourneyCard k={i} />
          </div>
        </div>
      </div>
    </section>
  )
}

function JourneyCard({ k }: { k: number }) {
  const card = "rounded-2xl border border-white/10 bg-white/10 p-4 backdrop-blur sm:p-5"
  const stagger = (n: number) => ({ animationDelay: `${n * 120}ms`, animationFillMode: "backwards" as const })
  if (k === 0) return (
    <div className="space-y-3">
      {[["WhatsApp", "Is this available in red?", "bg-emerald-500"], ["Instagram", "price?? 😍", "bg-pink-500"], ["Messenger", "Do you deliver to Biratnagar?", "bg-blue-500"], ["Email", "Re: bulk order for our office", "bg-amber-500"]].map(([c, t, d], n) => (
        <div key={c} className={cn(card, "focus-in flex items-center gap-3")} style={stagger(n)}>
          <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", d)} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-3">
            <span className="text-xs font-semibold text-blue-200 sm:w-24 sm:shrink-0">{c}</span>
            <span className="text-sm text-white">{t}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-400/20 px-2.5 py-1 text-xs font-semibold text-emerald-200"><Check className="h-3 w-3" /> Answered</span>
        </div>
      ))}
    </div>
  )
  if (k === 1) return (
    <div className={cn(card, "space-y-3")}>
      <p className="text-xs font-bold uppercase tracking-widest text-blue-200">Order created by Torcia AI</p>
      {[["Item", "Kurta set · Maroon"], ["Size", "L"], ["Deliver to", "Lalitpur-3, Jawalakhel"], ["Payment", "QR · Rs. 3,850"]].map(([a, b], n) => (
        <div key={a} className="flex justify-between gap-4 border-b border-white/10 pb-2 text-sm animate-in fade-in duration-500" style={stagger(n)}><span className="text-blue-200">{a}</span><span className="text-right font-semibold text-white">{b}</span></div>
      ))}
      <div className="flex items-center gap-2 rounded-xl bg-emerald-400/20 px-3 py-2 text-sm font-semibold text-emerald-200"><Check className="h-4 w-4" /> In stock: reserved for this customer</div>
    </div>
  )
  if (k === 2) return (
    <div className={cn(card, "flex flex-col items-center gap-4 py-8 text-center sm:py-10")}>
      <div className="relative rounded-2xl bg-white p-4"><QrCode className="h-28 w-28 text-slate-900" /><span className="absolute -right-3 -top-3 flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg animate-in zoom-in duration-500 [animation-delay:600ms] [animation-fill-mode:backwards]"><Check className="h-5 w-5" /></span></div>
      <p className="text-2xl font-bold text-white">Rs. 3,850 received</p>
      <p className="text-sm text-blue-200">Verified automatically · invoice sent to the customer</p>
    </div>
  )
  if (k === 3) return (
    <div className="space-y-3">
      {[[Package, "Your order #1042 is packed and leaves today 📦"], [Bell, "Out for delivery. The rider will call before arriving."], [Sparkles, "Delivered! How was everything? Reply 1–5 ⭐"]].map(([I, t], n) => {
        const Icon = I as ElementType
        return <div key={n} className={cn(card, "focus-in flex items-center gap-3")} style={stagger(n)}><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/20 text-blue-200"><Icon className="h-5 w-5" /></span><span className="text-sm text-white">{t as string}</span></div>
      })}
    </div>
  )
  return (
    <div className={cn(card, "space-y-4")}>
      <div className="flex items-end justify-between"><div><p className="text-xs text-blue-200">Revenue this month</p><p className="text-2xl font-bold text-white sm:text-3xl">Rs. 4,82,300</p></div><span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-blue-100">Example</span></div>
      <div className="flex h-28 items-end gap-1.5">{[30, 42, 38, 55, 48, 62, 58, 70, 66, 82, 78, 95].map((h, n) => <span key={n} className="journey-bar flex-1 origin-bottom rounded-t bg-gradient-to-t from-indigo-500 to-blue-300" style={{ height: `${h}%`, animationDelay: `${n * 40}ms`, animationFillMode: "backwards" }} />)}</div>
    </div>
  )
}

/* ── FAQ accordion ──────────────────────────────────────────────────────────────── */

export function FaqBlock({ title = "Frequently asked questions", sub, items }: { title?: ReactNode; sub?: ReactNode; items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(0)
  return (
    <section className="mx-auto mb-20 max-w-4xl px-4 sm:mb-32 sm:px-6">
      <Heading eyebrow="FAQ" title={title} sub={sub} />
      <Reveal className="space-y-3">
        {items.map((f, n) => {
          const on = open === n
          return (
            <div key={f.q} className={cn("rounded-3xl border transition-all duration-300", on ? "border-indigo-100 bg-white shadow-lg" : "border-slate-100 bg-slate-50 hover:bg-slate-100/70")}>
              <button onClick={() => setOpen(on ? null : n)} aria-expanded={on} className="flex w-full items-center gap-4 px-5 py-4 text-left sm:px-7 sm:py-5">
                <span className="flex-1 text-base font-bold text-slate-900 sm:text-lg">{f.q}</span>
                <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all duration-300", on ? "rotate-180 bg-indigo-600 text-white" : "bg-white text-slate-400 ring-1 ring-slate-200")}><ChevronDown className="h-4 w-4" /></span>
              </button>
              <div className={cn("grid transition-all duration-300 ease-out", on ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
                <div className="overflow-hidden"><p className="px-5 pb-5 text-[15px] leading-relaxed text-slate-600 sm:px-7 sm:pb-6 sm:text-base">{f.a}</p></div>
              </div>
            </div>
          )
        })}
      </Reveal>
    </section>
  )
}

/* ── Closing call to action (light, like the help page card) ────────────────────── */

export function CtaBlock({ title, sub, cta = "Start free" }: { title: ReactNode; sub: ReactNode; cta?: string }) {
  return (
    <section className="mx-auto mb-20 max-w-4xl px-4 sm:mb-24 sm:px-6">
      <Reveal className="relative overflow-hidden rounded-[2rem] border border-slate-100 bg-white px-6 py-10 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)] sm:rounded-[3rem] sm:p-16">
        <div className="absolute -left-20 -top-20 h-64 w-64 rounded-full bg-indigo-100/60 blur-3xl" />
        <div className="absolute -bottom-20 -right-20 h-64 w-64 rounded-full bg-purple-100/60 blur-3xl" />
        <div className="relative">
          <h3 className="mb-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">{title}</h3>
          <p className="mx-auto mb-8 max-w-md text-lg text-slate-500">{sub}</p>
          <Link href="/auth/signup" className="group inline-flex items-center gap-2 rounded-full bg-slate-900 px-8 py-4 font-semibold text-white shadow-lg transition-all hover:bg-slate-800 hover:shadow-xl">
            {cta} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </Link>
          <p className="mt-5 text-sm text-slate-400">Free forever on Starter · No credit card required</p>
        </div>
      </Reveal>
    </section>
  )
}
