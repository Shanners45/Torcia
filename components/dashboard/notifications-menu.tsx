"use client"

import React, { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Bell, MessageSquare, Package, Ticket, CreditCard, CheckCheck, Inbox, Megaphone } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { formatMoney, timeAgo } from "@/lib/utils"

type Notice = {
  id: string
  kind: "chat" | "order" | "ticket" | "billing" | "notice"
  noticeId?: string
  unreadNotice?: boolean
  title: string
  body: string
  href: string
  at: string
}

const SEEN_KEY = "torcia:notifications-seen-at"

const KIND_STYLE: Record<Notice["kind"], { icon: React.ElementType; cls: string }> = {
  chat: { icon: MessageSquare, cls: "bg-rose-50 text-rose-500" },
  order: { icon: Package, cls: "bg-emerald-50 text-emerald-600" },
  ticket: { icon: Ticket, cls: "bg-amber-50 text-amber-600" },
  billing: { icon: CreditCard, cls: "bg-indigo-50 text-indigo-600" },
  notice: { icon: Megaphone, cls: "bg-violet-50 text-violet-600" },
}

/**
 * Topbar bell. Shows what needs someone's attention right now: chats escalated to a human,
 * paid orders waiting to be packed, urgent/high tickets, and plan problems. Read-only; it
 * uses the signed-in user's RLS-scoped queries, so it never shows another store's data.
 */
export function NotificationsMenu() {
  const { merchant, tier, role } = useMerchant()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<Notice[]>([])
  const [loading, setLoading] = useState(true)
  const [seenAt, setSeenAt] = useState(0)

  useEffect(() => { setSeenAt(Number(localStorage.getItem(SEEN_KEY)) || 0) }, [])

  const load = useCallback(async () => {
    if (!merchant) return
    const canSeeChats = role !== "order_manager"
    const [chats, orders, tickets, notices] = await Promise.all([
      canSeeChats
        ? supabase.from("conversations").select("id, last_message_preview, last_message_at, updated_at, contact:contacts(name, phone)")
            .eq("merchant_id", merchant.id).eq("status", "escalated").order("updated_at", { ascending: false }).limit(10)
        : Promise.resolve({ data: [] as any[] }),
      supabase.from("orders").select("id, customer_name, amount, currency, paid_at, payment_verified_at, updated_at")
        .eq("merchant_id", merchant.id).eq("status", "paid").order("updated_at", { ascending: false }).limit(10),
      canSeeChats
        ? supabase.from("tickets").select("id, title, priority, created_at")
            .eq("merchant_id", merchant.id).in("status", ["open", "in_progress"]).in("priority", ["high", "urgent"])
            .order("created_at", { ascending: false }).limit(10)
        : Promise.resolve({ data: [] as any[] }),
      // Messages from Torcia: plan expiry, KYC decisions, announcements (table may not exist yet).
      supabase.from("merchant_notifications").select("id, title, body, link, severity, read_at, created_at")
        .eq("merchant_id", merchant.id).order("created_at", { ascending: false }).limit(15),
    ])

    const next: Notice[] = []
    for (const n of ((notices as any).data || []) as any[]) {
      if (n.read_at && Date.now() - new Date(n.created_at).getTime() > 3 * 86_400_000) continue
      next.push({
        id: `notice-${n.id}`, noticeId: n.id, unreadNotice: !n.read_at, kind: n.severity === "critical" || n.severity === "warning" ? "billing" : "notice",
        title: n.title, body: n.body || "", href: n.link || "/dashboard", at: n.created_at,
      })
    }
    for (const c of (chats.data || []) as any[]) {
      const contact = Array.isArray(c.contact) ? c.contact[0] : c.contact
      next.push({
        id: `chat-${c.id}`, kind: "chat",
        title: `${contact?.name || contact?.phone || "A customer"} needs a reply`,
        body: c.last_message_preview || "Handed over from the AI",
        href: `/dashboard/inbox?c=${c.id}`, at: c.updated_at || c.last_message_at,
      })
    }
    for (const o of (orders.data || []) as any[]) {
      next.push({
        id: `order-${o.id}`, kind: "order",
        title: `Paid order ready to pack`,
        body: `${o.customer_name || "Customer"} · ${formatMoney(o.amount, o.currency || undefined)}`,
        href: `/dashboard/orders?o=${o.id}`, at: o.paid_at || o.payment_verified_at || o.updated_at,
      })
    }
    for (const t of (tickets.data || []) as any[]) {
      next.push({
        id: `ticket-${t.id}`, kind: "ticket",
        title: `${t.priority === "urgent" ? "Urgent" : "High priority"} ticket`,
        body: t.title, href: `/dashboard/tickets?t=${t.id}`, at: t.created_at,
      })
    }
    if (role === "admin" && tier) {
      const lapsed = merchant.current_period_end && new Date(merchant.current_period_end).getTime() < Date.now()
      const nearLimit = tier.max_ai_replies > 0 && (merchant.ai_replies_used || 0) >= tier.max_ai_replies * 0.9
      if (lapsed) next.push({ id: "billing-lapsed", kind: "billing", title: "Your plan has ended", body: "Renew to restore your AI and order limits.", href: "/dashboard/billing", at: merchant.current_period_end })
      else if (nearLimit) next.push({ id: "billing-limit", kind: "billing", title: "AI replies almost used up", body: `${merchant.ai_replies_used} of ${tier.max_ai_replies} used this month.`, href: "/dashboard/billing", at: merchant.usage_reset_at || new Date().toISOString() })
    }
    next.sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime())
    setItems(next)
    setLoading(false)
  }, [merchant, tier, role, supabase])

  useEffect(() => {
    if (!merchant) return
    load()
    const ch = supabase.channel(`notifications_${merchant.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations", filter: `merchant_id=eq.${merchant.id}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `merchant_id=eq.${merchant.id}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "tickets", filter: `merchant_id=eq.${merchant.id}` }, load)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "merchant_notifications", filter: `merchant_id=eq.${merchant.id}` }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [merchant, load, supabase])

  const isNew = (n: Notice) => (n.noticeId ? !!n.unreadNotice : new Date(n.at || 0).getTime() > seenAt)
  const unread = items.filter(isNew).length

  const markNoticesRead = (ids: string[]) => {
    if (!ids.length) return
    setItems((list) => list.map((n) => (n.noticeId && ids.includes(n.noticeId) ? { ...n, unreadNotice: false } : n)))
    supabase.from("merchant_notifications").update({ read_at: new Date().toISOString() }).in("id", ids).is("read_at", null).then(() => {})
  }

  const markAllRead = () => {
    const now = Date.now()
    localStorage.setItem(SEEN_KEY, String(now))
    setSeenAt(now)
    markNoticesRead(items.filter((n) => n.noticeId && n.unreadNotice).map((n) => n.noticeId!))
  }

  const go = (n: Notice) => {
    if (n.noticeId && n.unreadNotice) markNoticesRead([n.noticeId])
    setOpen(false)
    router.push(n.href)
  }

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o && unread > 0) markAllRead() }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={unread > 0 ? `${unread} new notifications` : "Notifications"}
          className={`relative rounded-full p-2 transition-all duration-200 ${open ? "bg-[#F3E8FF] text-[#6366F1]" : "text-slate-400 hover:bg-[#F3E8FF] hover:text-[#6366F1]"}`}
        >
          <Bell className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-white bg-rose-500 px-1 text-[10px] font-bold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={10} className="w-[380px] overflow-hidden rounded-2xl border-slate-200 p-0 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div>
            <p className="text-[14px] font-bold text-slate-800">Notifications</p>
            <p className="text-[11px] text-slate-400">{items.length ? `${items.length} item${items.length > 1 ? "s" : ""} need attention` : "You're all caught up"}</p>
          </div>
          {unread > 0 && (
            <button onClick={markAllRead} className="flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-semibold text-[#6366F1] hover:bg-[#F3E8FF]">
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </button>
          )}
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {loading ? (
            <div className="space-y-3 p-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex gap-3">
                  <div className="shimmer h-9 w-9 rounded-xl" />
                  <div className="flex-1 space-y-2"><div className="shimmer h-3 w-2/3 rounded" /><div className="shimmer h-3 w-1/2 rounded" /></div>
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-10 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-50"><Inbox className="h-6 w-6 text-slate-300" /></div>
              <p className="text-[13px] font-semibold text-slate-600">Nothing needs you right now</p>
              <p className="mt-1 text-[12px] text-slate-400">Escalated chats, paid orders and urgent tickets show up here.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-50">
              {items.map((n) => {
                const { icon: Icon, cls } = KIND_STYLE[n.kind]
                const fresh = isNew(n)
                return (
                  <li key={n.id}>
                    <button onClick={() => go(n)} className={`flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 ${fresh ? "bg-[#FAF7FF]" : ""}`}>
                      <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl ${cls}`}><Icon className="h-4 w-4" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[13px] font-semibold text-slate-800">{n.title}</span>
                          {fresh && <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-[#6366F1]" />}
                        </span>
                        <span className="block truncate text-[12px] text-slate-500">{n.body}</span>
                        {n.at && <span className="mt-0.5 block text-[11px] text-slate-400">{timeAgo(n.at)}</span>}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <div className="grid grid-cols-2 border-t border-slate-100 text-[12px] font-semibold">
          {role !== "order_manager" && <Link href="/dashboard/inbox" onClick={() => setOpen(false)} className="px-4 py-2.5 text-center text-slate-500 hover:bg-slate-50 hover:text-[#6366F1]">Open inbox</Link>}
          <Link href="/dashboard/orders" onClick={() => setOpen(false)} className={`px-4 py-2.5 text-center text-slate-500 hover:bg-slate-50 hover:text-[#6366F1] ${role === "order_manager" ? "col-span-2" : "border-l border-slate-100"}`}>View orders</Link>
        </div>
      </PopoverContent>
    </Popover>
  )
}
