"use client"

import { currencyLabel } from "@/lib/locale"
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  MessageSquare, Search, Plus, Phone, Send, ImageIcon, Bot, CheckCheck, CreditCard, Loader2, Box, MapPin,
  PanelLeftClose, PanelLeftOpen, ArrowLeft, User as UserIcon, Link2Off, Link2, ClipboardList, X, CheckCircle2,
  RotateCcw, AlertTriangle, Zap, Clock, UserCheck, Inbox as InboxIcon,
} from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { cn, formatMoney, formatTime, formatPhone, timeAgo } from "@/lib/utils"
import { InboxSkeleton, Bone } from "@/components/dashboard/skeletons"
import { STATUS_META, normalizeOrderStatus, shortOrderId } from "@/lib/orders/status"

type Channel = "all" | "whatsapp" | "instagram" | "messenger" | "tiktok" | "email"
type ChatFilter = "all" | "ai_handling" | "human_needed" | "resolved"

const CHANNELS: { key: Channel; label: string; iconUrl: string; connectable: boolean }[] = [
  { key: "all", label: "All channels", iconUrl: "", connectable: false },
  { key: "whatsapp", label: "WhatsApp", iconUrl: "https://upload.wikimedia.org/wikipedia/commons/6/6b/WhatsApp.svg", connectable: true },
  { key: "instagram", label: "Instagram", iconUrl: "https://upload.wikimedia.org/wikipedia/commons/e/e7/Instagram_logo_2016.svg", connectable: true },
  { key: "messenger", label: "Messenger", iconUrl: "https://upload.wikimedia.org/wikipedia/commons/b/be/Facebook_Messenger_logo_2020.svg", connectable: true },
  { key: "tiktok", label: "TikTok", iconUrl: "https://upload.wikimedia.org/wikipedia/en/a/a9/TikTok_logo.svg", connectable: false },
  { key: "email", label: "Email", iconUrl: "https://upload.wikimedia.org/wikipedia/commons/7/7e/Gmail_icon_%282020%29.svg", connectable: true },
]

const MESSAGE_PAGE = 50

const QUICK_REPLIES = [
  { label: "Ask address", text: "Could you please share your full delivery address and a contact number? 🙏" },
  { label: "Payment received", text: "Dhanyabad! We've received your payment. Your order is being prepared now. 📦" },
  { label: "Out of stock", text: "Maaf garnus hajur, this item is out of stock right now. Would you like me to suggest something similar?" },
  { label: "Delivery time", text: "Inside the valley we usually deliver within 1–2 days, and 3–5 days outside the valley." },
  { label: "Thanks", text: "Thank you for shopping with us! Let us know if there's anything else we can help with. 😊" },
]

const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000

export default function InboxPage() {
  return (
    <Suspense fallback={<InboxSkeleton />}>
      <Inbox />
    </Suspense>
  )
}

function Inbox() {
  const supabase = useMemo(() => createClient(), [])
  const { merchant } = useMerchant()
  const searchParams = useSearchParams()

  const [selectedChannel, setSelectedChannel] = useState<Channel>("all")
  const [selectedFilter, setSelectedFilter] = useState<ChatFilter>("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [conversations, setConversations] = useState<any[]>([])
  const [messages, setMessages] = useState<any[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [hasOlder, setHasOlder] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({})
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null)
  const [messageInput, setMessageInput] = useState("")
  const [loading, setLoading] = useState(true)
  const [connectedPlatforms, setConnectedPlatforms] = useState<Set<string>>(new Set())
  const [products, setProducts] = useState<any[]>([])
  const [teamMembers, setTeamMembers] = useState<any[]>([])
  const [customerTickets, setCustomerTickets] = useState<any[]>([])
  const [customerOrders, setCustomerOrders] = useState<any[]>([])
  // null = follow the layout (open when there is room); true/false = the user chose
  const [profilePref, setProfilePref] = useState<boolean | null>(null)
  const [showProductModal, setShowProductModal] = useState(false)
  const [showAssignModal, setShowAssignModal] = useState(false)
  const [showQRModal, setShowQRModal] = useState(false)
  const [showTicketModal, setShowTicketModal] = useState(false)
  const [searchProductQuery, setSearchProductQuery] = useState("")
  const [selectedProduct, setSelectedProduct] = useState<any>(null)
  const [qrAmount, setQrAmount] = useState("")
  const [qrRemarks, setQrRemarks] = useState("")
  const [showQrProductSuggestions, setShowQrProductSuggestions] = useState(false)
  const [isSendingQR, setIsSendingQR] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [ticketInput, setTicketInput] = useState({ title: "", description: "", priority: "medium", order_id: "" })
  const [zoomedImage, setZoomedImage] = useState<string | null>(null)
  const [channelsPref, setChannelsPref] = useState<"auto" | "expanded" | "collapsed">("auto")
  const rootRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const selectedChatIdRef = useRef<string | null>(null)

  const selectedChat = conversations.find((c) => c.id === selectedChatId) || null
  const aiActive = selectedChat ? selectedChat.status === "ai_handling" || selectedChat.status === "active" : false

  // Measure the space the inbox actually has (it changes with the main sidebar and window size).
  const loaded = !loading && !!merchant
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    setWidth(Math.round(el.getBoundingClientRect().width))
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [loaded])
  useEffect(() => { selectedChatIdRef.current = selectedChatId }, [selectedChatId])

  const fetchConversations = useCallback(async () => {
    if (!merchant) return
    const { data, error } = await supabase
      .from("conversations")
      .select("*, contact:contacts(*)")
      .eq("merchant_id", merchant.id)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(300)
    if (error) toast.error("Couldn't refresh conversations.")
    else setConversations(data || [])
    setLoading(false)
  }, [merchant, supabase])

  // Load once the merchant is known (the old version captured merchant=null and never loaded products/team).
  useEffect(() => {
    if (!merchant) return
    fetchConversations()
    supabase.from("products").select("id, name, price, image_url, product_tag, in_stock").eq("merchant_id", merchant.id).order("name")
      .then(({ data }) => setProducts(data || []))
    supabase.from("team_members").select("id, name, email, role, status").eq("merchant_id", merchant.id).eq("status", "active")
      .then(({ data }) => setTeamMembers(data || []))
    supabase.from("integrations").select("platform, is_active").eq("merchant_id", merchant.id)
      .then(({ data }) => setConnectedPlatforms(new Set((data || []).filter((i) => i.is_active !== false).map((i) => i.platform))))

    const convChannel = supabase
      .channel(`inbox_conv_${merchant.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations", filter: `merchant_id=eq.${merchant.id}` }, () => fetchConversations())
      .subscribe()
    const msgChannel = supabase
      .channel(`inbox_msg_${merchant.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `merchant_id=eq.${merchant.id}` }, (payload) => {
        const m = payload.new as any
        if (m.conversation_id !== selectedChatIdRef.current) return
        setMessages((prev) => {
          if (prev.some((x) => x.id === m.id)) return prev
          // Replace the matching optimistic bubble, if any
          const tempIdx = prev.findIndex((x) => String(x.id).startsWith("temp-") && x.content === m.content)
          if (tempIdx >= 0) { const copy = [...prev]; copy[tempIdx] = m; return copy }
          return [m, ...prev]
        })
      })
      .subscribe()
    // Safety net in case realtime drops
    const poll = setInterval(fetchConversations, 30_000)
    return () => { supabase.removeChannel(convChannel); supabase.removeChannel(msgChannel); clearInterval(poll) }
  }, [merchant, supabase, fetchConversations])

  // Deep link: /dashboard/inbox?c=<conversationId>
  useEffect(() => {
    const c = searchParams.get("c")
    if (c && conversations.some((x) => x.id === c) && !selectedChatId) setSelectedChatId(c)
    // From Customers: /dashboard/inbox?contact=<contactId> opens that customer's latest chat.
    const contactId = searchParams.get("contact")
    if (contactId && !selectedChatId) {
      const conv = conversations.find((x) => x.contact_id === contactId || x.contact?.id === contactId)
      if (conv) { setSelectedFilter(conv.status === "resolved" || conv.status === "archived" ? "resolved" : "all"); setSelectedChatId(conv.id) }
    }
  }, [searchParams, conversations, selectedChatId])

  // Load the selected chat
  useEffect(() => {
    if (!selectedChat) { setMessages([]); setCustomerTickets([]); setCustomerOrders([]); return }
    setMessagesLoading(true)
    // Newest 50 first; older messages load on demand (keeps long chats fast).
    supabase.from("messages").select("*").eq("conversation_id", selectedChat.id).order("created_at", { ascending: false }).limit(MESSAGE_PAGE)
      .then(({ data }) => { setMessages(data || []); setHasOlder((data || []).length === MESSAGE_PAGE); setMessagesLoading(false) })
    if (selectedChat.unread_count > 0) {
      supabase.from("conversations").update({ unread_count: 0 }).eq("id", selectedChat.id).then(() => {})
      setConversations((prev) => prev.map((c) => (c.id === selectedChat.id ? { ...c, unread_count: 0 } : c)))
    }
    if (selectedChat.contact?.id) {
      supabase.from("tickets").select("*").eq("contact_id", selectedChat.contact.id).order("created_at", { ascending: false })
        .then(({ data }) => setCustomerTickets(data || []))
      const phone = selectedChat.contact.phone
      let q = supabase.from("orders").select("*").eq("merchant_id", selectedChat.merchant_id).order("created_at", { ascending: false }).limit(20)
      q = phone ? q.or(`contact_id.eq.${selectedChat.contact.id},customer_phone.eq.${phone}`) : q.eq("contact_id", selectedChat.contact.id)
      q.then(({ data }) => setCustomerOrders(data || []))
    }
  }, [selectedChat?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const loadOlder = async () => {
    if (!selectedChat || !messages.length) return
    setLoadingOlder(true)
    const oldest = messages[messages.length - 1].created_at
    const { data } = await supabase.from("messages").select("*").eq("conversation_id", selectedChat.id)
      .lt("created_at", oldest).order("created_at", { ascending: false }).limit(MESSAGE_PAGE)
    setMessages((prev) => [...prev, ...(data || []).filter((m) => !prev.some((x) => x.id === m.id))])
    setHasOlder((data || []).length === MESSAGE_PAGE)
    setLoadingOlder(false)
  }

  // Images are stored privately; swap their references for short-lived links.
  useEffect(() => {
    const refs = messages.map((m) => m.media_url).filter((u): u is string => typeof u === "string" && u.startsWith("storage:") && !mediaUrls[u])
    if (!refs.length) return
    fetch("/api/media", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refs: refs.slice(0, 100) }) })
      .then((r) => r.json()).then((d) => d?.urls && setMediaUrls((prev) => ({ ...prev, ...d.urls }))).catch(() => {})
  }, [messages]) // eslint-disable-line react-hooks/exhaustive-deps

  const mediaSrc = (u?: string | null) => (!u ? null : u.startsWith("storage:") ? mediaUrls[u] || null : u.startsWith("whatsapp_media:") ? null : u)

  const updateConversation = async (patch: Record<string, unknown>, successMsg?: string) => {
    if (!selectedChat) return
    const prev = conversations
    setConversations((list) => list.map((c) => (c.id === selectedChat.id ? { ...c, ...patch } : c)))
    const { error } = await supabase.from("conversations").update(patch).eq("id", selectedChat.id)
    if (error) {
      setConversations(prev)
      toast.error("Couldn't update this conversation.")
      return false
    }
    if (successMsg) toast.success(successMsg)
    return true
  }

  const takeOver = () => updateConversation({ status: "escalated" }, "You've taken over. The AI won't reply in this chat.")
  const handBackToAI = () => updateConversation({ status: "ai_handling", assigned_member_id: null }, "Torcia AI is handling this chat again.")
  const resolveChat = () => updateConversation({ status: "resolved" }, "Conversation marked as resolved.")
  const reopenChat = () => updateConversation({ status: "escalated" }, "Conversation reopened.")

  const sendMessage = async (content: string, imageUrl?: string) => {
    if (!content.trim() || !selectedChat) return false
    if (aiActive) await takeOver()
    const tempId = "temp-" + Date.now()
    setMessages((prev) => [{
      id: tempId, conversation_id: selectedChat.id, content, sender_type: "agent", is_ai_generated: false,
      message_type: imageUrl ? "image" : "text", media_url: imageUrl, created_at: new Date().toISOString(), _pending: true,
    }, ...prev])
    setIsSending(true)
    try {
      const res = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: selectedChat.id, content, image_url: imageUrl }),
      })
      const data = await res.json()
      if (!res.ok) {
        setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, _pending: false, _failed: data.error || "Not delivered" } : m)))
        toast.error(data.error || "Message not delivered")
        return false
      }
      setMessages((prev) => prev.some((m) => m.id === data.message.id)
        ? prev.filter((m) => m.id !== tempId)
        : prev.map((m) => (m.id === tempId ? data.message : m)))
      return true
    } catch {
      setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, _pending: false, _failed: "Network error" } : m)))
      toast.error("Network error. Message not sent.")
      return false
    } finally {
      setIsSending(false)
    }
  }

  const handleSend = async () => {
    const content = messageInput.trim()
    if (!content) return
    setMessageInput("")
    if (textareaRef.current) textareaRef.current.style.height = "auto"
    await sendMessage(content)
  }

  const retry = async (msg: any) => {
    setMessages((prev) => prev.filter((m) => m.id !== msg.id))
    await sendMessage(msg.content, msg.media_url || undefined)
  }

  const assignTo = async (member: any) => {
    setShowAssignModal(false)
    const ok = await updateConversation({ status: "escalated", assigned_member_id: member.id })
    if (ok) toast.success(`Assigned to ${member.name || member.email}`)
    else await updateConversation({ status: "escalated" }) // column not migrated yet: at least pause the AI
  }

  const handleCreateTicket = async () => {
    if (!ticketInput.title.trim() || !merchant || !selectedChat?.contact?.id) return
    const { data, error } = await supabase.from("tickets").insert({
      merchant_id: merchant.id,
      contact_id: selectedChat.contact.id,
      title: ticketInput.title.trim(),
      description: ticketInput.description.trim() || null,
      priority: ticketInput.priority,
      order_id: ticketInput.order_id || null,
      status: "open",
    }).select().single()
    if (error || !data) { toast.error("Couldn't create the ticket."); return }
    // Link the ticket to this chat when the column exists (migration 20261128)
    supabase.from("tickets").update({ conversation_id: selectedChat.id }).eq("id", data.id).then(() => {})
    setCustomerTickets((prev) => [data, ...prev])
    setShowTicketModal(false)
    setTicketInput({ title: "", description: "", priority: "medium", order_id: "" })
    toast.success(`Ticket #${data.id.substring(0, 8).toUpperCase()} created`)
    await sendMessage(`We've opened a support ticket for your issue (reference #${data.id.substring(0, 8).toUpperCase()}). We'll update you here as soon as it's sorted. 🙏`)
  }

  const sendQR = async () => {
    if (!selectedChat) return
    const amount = Number(qrAmount)
    if (!Number.isFinite(amount) || amount <= 0) { toast.error("Enter a valid amount."); return }
    setIsSendingQR(true)
    try {
      const res = await fetch("/api/messages/send-qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: selectedChat.id, amount, remarks: qrRemarks.trim() }),
      })
      const data = await res.json()
      if (!res.ok || data.error) { toast.error(data.error || "Couldn't generate the QR."); return }
      if (aiActive) await takeOver()
      setShowQRModal(false); setQrAmount(""); setQrRemarks("")
      toast.success(`Payment QR for ${formatMoney(amount)} sent. We'll confirm automatically when it's paid.`)
    } catch {
      toast.error("Network error sending QR.")
    } finally {
      setIsSendingQR(false)
    }
  }

  const getChannelIcon = (platform: string, size = "w-4 h-4") => {
    const ch = CHANNELS.find((c) => c.key === platform)
    // eslint-disable-next-line @next/next/no-img-element
    return ch?.iconUrl ? <img src={ch.iconUrl} alt={platform} className={cn(size, "object-contain")} /> : <MessageSquare className={size} />
  }

  const counts = useMemo(() => ({
    all: conversations.length,
    ai_handling: conversations.filter((c) => c.status === "ai_handling" || c.status === "active").length,
    human_needed: conversations.filter((c) => c.status === "escalated").length,
    resolved: conversations.filter((c) => c.status === "resolved" || c.status === "archived").length,
  }), [conversations])

  const filteredConversations = conversations.filter((c) => {
    if (selectedChannel !== "all" && c.platform !== selectedChannel) return false
    if (selectedFilter === "ai_handling" && !(c.status === "ai_handling" || c.status === "active")) return false
    if (selectedFilter === "human_needed" && c.status !== "escalated") return false
    if (selectedFilter === "resolved" && !(c.status === "resolved" || c.status === "archived")) return false
    if (selectedFilter === "all" && (c.status === "resolved" || c.status === "archived")) return false
    const q = searchQuery.trim().toLowerCase()
    if (q && ![c.contact?.name, c.contact?.phone, c.last_message_preview].some((v) => String(v || "").toLowerCase().includes(q))) return false
    return true
  })

  // WhatsApp only allows free-form replies within 24h of the customer's last message.
  const lastCustomerMsg = messages.find((m) => m.sender_type === "customer")
  const windowClosed = selectedChat?.platform === "whatsapp" && !!lastCustomerMsg &&
    Date.now() - new Date(lastCustomerMsg.created_at.endsWith("Z") || lastCustomerMsg.created_at.includes("+") ? lastCustomerMsg.created_at : lastCustomerMsg.created_at + "Z").getTime() > WHATSAPP_WINDOW_MS

  const assignedMember = selectedChat?.assigned_member_id ? teamMembers.find((t) => t.id === selectedChat.assigned_member_id) : null
  const channelMeta = CHANNELS.find((c) => c.key === selectedChannel)!
  const channelNotConnected = selectedChannel !== "all" && !connectedPlatforms.has(selectedChannel)

  /*
   * Responsive layout. The chat is the most important box and always keeps at least
   * CHAT_MIN px. When space runs out, panels give way in this order:
   *   1. the customer panel stops sitting beside the chat and slides over it instead,
   *   2. the views/channels column shrinks to an icon rail,
   *   3. the conversation list narrows,
   *   4. below ~820px, list and chat are shown one at a time (with a back button).
   */
  const GAP = 16, CHAT_MIN = 440, PROFILE_W = 300
  const w = width || 1400
  const channelsCollapsed = channelsPref === "auto" ? w < 1240 : channelsPref === "collapsed"
  const channelsW = channelsCollapsed ? 72 : 208
  const listW = w >= 1100 ? 320 : 280
  const singlePane = w < 820
  const chatSpace = singlePane ? w : w - channelsW - listW - GAP * 2
  const profileInline = !singlePane && chatSpace - PROFILE_W - GAP >= CHAT_MIN
  const showProfile = profilePref ?? profileInline
  const compactHeader = (profileInline && showProfile ? chatSpace - PROFILE_W - GAP : chatSpace) < 640
  const toggleChannels = () => setChannelsPref(channelsCollapsed ? "expanded" : "collapsed")

  if (loading || !merchant) return <InboxSkeleton />

  return (
    <div ref={rootRef} className="flex h-[calc(100dvh-7rem)] min-w-0 gap-4 overflow-hidden">
      {/* COLUMN 1: Channels & views */}
      <aside style={{ width: channelsW }} className={cn("flex shrink-0 flex-col transition-[width] duration-300", singlePane && selectedChat && "hidden")}>
        <div className="flex flex-1 flex-col overflow-y-auto rounded-[24px] border border-slate-100 bg-white p-3 shadow-[0_8px_30px_rgb(0,0,0,0.04)] scrollbar-none">
          <div className={cn("mb-3 flex items-center px-2 pt-1", channelsCollapsed ? "justify-center" : "justify-between")}>
            {!channelsCollapsed && <h2 className="text-[14px] font-bold text-slate-900">Inbox</h2>}
            <button onClick={toggleChannels} className="rounded-lg p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-600"
              aria-label={channelsCollapsed ? "Expand panel" : "Collapse panel"} title={channelsCollapsed ? "Show labels" : "Collapse to icons"}>
              {channelsCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          </div>

          <p className={cn("mb-1.5 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400", channelsCollapsed && "sr-only")}>Views</p>
          <div className="mb-5 space-y-0.5">
            {([
              { key: "all", label: "Open chats", icon: InboxIcon, color: "text-slate-500" },
              { key: "human_needed", label: "Needs attention", icon: ClipboardList, color: "text-rose-500" },
              { key: "ai_handling", label: "AI handling", icon: Bot, color: "text-indigo-500" },
              { key: "resolved", label: "Resolved", icon: CheckCircle2, color: "text-emerald-500" },
            ] as const).map((v) => (
              <button key={v.key} onClick={() => setSelectedFilter(v.key)} title={channelsCollapsed ? v.label : undefined}
                className={cn("flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-semibold transition",
                  channelsCollapsed && "justify-center",
                  selectedFilter === v.key ? "bg-[#F3E8FF] text-[#6366F1]" : "text-slate-600 hover:bg-slate-50")}>
                <v.icon className={cn("h-4 w-4 shrink-0", selectedFilter === v.key ? "text-[#6366F1]" : v.color)} />
                {!channelsCollapsed && <span className="flex-1 text-left">{v.label}</span>}
                {!channelsCollapsed && (v.key === "human_needed" ? counts.human_needed > 0 : v.key !== "all") && (
                  <span className={cn("rounded-full px-1.5 text-[10px] font-bold", v.key === "human_needed" ? "bg-rose-100 text-rose-600" : "bg-slate-100 text-slate-500")}>
                    {counts[v.key]}
                  </span>
                )}
              </button>
            ))}
          </div>

          <p className={cn("mb-1.5 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400", channelsCollapsed && "sr-only")}>Channels</p>
          <div className="space-y-0.5">
            {CHANNELS.map((ch) => {
              const connected = ch.key === "all" || connectedPlatforms.has(ch.key)
              return (
                <button key={ch.key} onClick={() => { setSelectedChannel(ch.key); setSelectedChatId(null) }} title={channelsCollapsed ? ch.label : undefined}
                  className={cn("flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-semibold transition",
                    channelsCollapsed && "justify-center",
                    selectedChannel === ch.key ? "bg-[#F3E8FF] text-[#6366F1]" : "text-slate-600 hover:bg-slate-50")}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {ch.iconUrl ? <img src={ch.iconUrl} className={cn("h-4 w-4", !connected && "opacity-40 grayscale")} alt="" /> : <MessageSquare className="h-4 w-4 text-slate-400" />}
                  {!channelsCollapsed && <span className={cn("flex-1 text-left", !connected && "text-slate-400")}>{ch.label}</span>}
                  {!channelsCollapsed && ch.key !== "all" && (
                    connected
                      ? <span className="h-2 w-2 rounded-full bg-emerald-400" aria-label="Connected" />
                      : <span className="text-[9px] font-bold uppercase text-slate-400">{ch.connectable ? "Connect" : "Soon"}</span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </aside>

      {channelNotConnected ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-[24px] border border-slate-100 bg-white p-8 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-slate-50"><Link2Off className="h-9 w-9 text-slate-300" /></div>
          <h2 className="mb-2 text-[22px] font-bold text-slate-900">Connect {channelMeta.label}</h2>
          <p className="mb-8 max-w-md text-[14px] text-slate-500">
            {channelMeta.connectable
              ? `Connect your ${channelMeta.label} account to reply to customers and let Torcia AI take orders there.`
              : `${channelMeta.label} support is coming soon. We'll let you know as soon as it's available on your plan.`}
          </p>
          {channelMeta.connectable && (
            <a href="/dashboard/channels"
              className="flex items-center gap-2 rounded-xl bg-[#6366F1] px-6 py-3 text-[14px] font-bold text-white shadow-sm transition hover:bg-indigo-600">
              <Link2 className="h-5 w-5" /> Set up {channelMeta.label}
            </a>
          )}
        </div>
      ) : (
        <>
          {/* COLUMN 2: Conversation list */}
          <section style={singlePane ? undefined : { width: listW }}
            className={cn("flex shrink-0 flex-col overflow-hidden rounded-[24px] border border-slate-100 bg-white shadow-[0_8px_30px_rgb(0,0,0,0.04)]",
              singlePane && (selectedChat ? "hidden" : "min-w-0 flex-1"))}>
            <div className="border-b border-slate-100 p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[15px] font-bold text-slate-900">
                  {{ all: "Open chats", human_needed: "Needs attention", ai_handling: "AI handling", resolved: "Resolved" }[selectedFilter]}
                </h2>
                <span className="text-[12px] font-semibold text-slate-400">{filteredConversations.length}</span>
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search name, phone or message"
                  aria-label="Search conversations"
                  className="w-full rounded-xl border border-transparent bg-slate-50 py-2 pl-8 pr-8 text-[12px] outline-none transition focus:border-indigo-200 focus:bg-white focus:ring-2 focus:ring-indigo-50" />
                {searchQuery && <button onClick={() => setSearchQuery("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"><X className="h-3.5 w-3.5" /></button>}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {filteredConversations.length === 0 && (
                <div className="p-8 text-center">
                  <MessageSquare className="mx-auto mb-3 h-8 w-8 text-slate-200" />
                  <p className="text-[13px] font-bold text-slate-800">{searchQuery ? "No matching chats" : selectedFilter === "human_needed" ? "Nothing needs you right now 🎉" : "No conversations yet"}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{searchQuery ? "Try another name or number." : "New customer messages will appear here instantly."}</p>
                </div>
              )}
              {filteredConversations.map((conv) => {
                const isSelected = selectedChatId === conv.id
                const name = conv.contact?.name || formatPhone(conv.contact?.phone) || "Customer"
                const needsHuman = conv.status === "escalated"
                const unread = conv.unread_count > 0
                return (
                  <button key={conv.id} onClick={() => setSelectedChatId(conv.id)}
                    className={cn("relative w-full border-b border-slate-50 p-3.5 text-left transition",
                      isSelected ? "bg-indigo-50/50" : "hover:bg-slate-50")}>
                    {isSelected && <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-[#6366F1]" />}
                    <div className="flex items-start gap-3">
                      <div className="relative shrink-0">
                        <div className={cn("flex h-10 w-10 items-center justify-center overflow-hidden rounded-full text-[12px] font-bold",
                          needsHuman ? "bg-rose-100 text-rose-700" : "bg-[#F3E8FF] text-[#6366F1]")}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {conv.contact?.avatar_url ? <img src={conv.contact.avatar_url} alt="" className="h-full w-full object-cover" /> : name.substring(0, 2).toUpperCase()}
                        </div>
                        <div className="absolute -bottom-1 -right-1 rounded-full bg-white p-0.5 shadow-sm">{getChannelIcon(conv.platform, "w-3.5 h-3.5")}</div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="mb-0.5 flex items-center justify-between gap-2">
                          <span className={cn("truncate text-[13px]", unread ? "font-bold text-slate-900" : "font-semibold text-slate-800")}>{name}</span>
                          <span className={cn("shrink-0 text-[10px]", unread ? "font-bold text-[#6366F1]" : "text-slate-400")}>{timeAgo(conv.last_message_at)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <p className={cn("flex-1 truncate text-[12px]", unread ? "font-semibold text-slate-800" : "text-slate-500")}>{conv.last_message_preview || "Started a conversation"}</p>
                          {unread && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#6366F1] px-1.5 text-[10px] font-bold text-white">{conv.unread_count}</span>}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          {needsHuman ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold text-rose-600"><AlertTriangle className="h-2.5 w-2.5" /> Needs attention</span>
                          ) : conv.status === "resolved" ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-600"><CheckCircle2 className="h-2.5 w-2.5" /> Resolved</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold text-indigo-600"><Bot className="h-2.5 w-2.5" /> AI</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          </section>

          {/* COLUMN 3: Chat */}
          {selectedChat ? (
            <div className="relative flex min-w-0 flex-1 gap-4">
              <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[24px] border border-slate-100 bg-white shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
                {/* Header */}
                <header className="flex h-[68px] shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-5">
                  <div className="flex min-w-0 items-center gap-3">
                    {singlePane && (
                      <button onClick={() => setSelectedChatId(null)} aria-label="Back to conversations" className="-ml-2 rounded-full p-2 text-slate-500 hover:bg-slate-50">
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                    )}
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#F3E8FF] text-[13px] font-bold text-[#6366F1]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {selectedChat.contact?.avatar_url ? <img src={selectedChat.contact.avatar_url} alt="" className="h-full w-full object-cover" /> : (selectedChat.contact?.name || "CU").substring(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h3 className="flex items-center gap-1.5 truncate text-[14px] font-bold text-slate-900">
                        {selectedChat.contact?.name || "Customer"} {getChannelIcon(selectedChat.platform, "w-3.5 h-3.5")}
                      </h3>
                      <p className="flex items-center gap-1.5 truncate text-[12px] text-slate-500">
                        <Phone className="h-3 w-3" /> {formatPhone(selectedChat.contact?.phone)}
                        {assignedMember && <span className="ml-1 inline-flex items-center gap-1 text-indigo-600"><UserCheck className="h-3 w-3" /> {assignedMember.name || assignedMember.email}</span>}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {selectedChat.status === "resolved" ? (
                      <button onClick={reopenChat} className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-50">
                        <RotateCcw className="h-3.5 w-3.5" /> Reopen
                      </button>
                    ) : (
                      <>
                        {aiActive ? (
                          <button onClick={takeOver} className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-slate-800">
                            <UserIcon className="h-3.5 w-3.5" /> Take over
                          </button>
                        ) : (
                          <button onClick={handBackToAI} className="flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-[12px] font-semibold text-indigo-600 hover:bg-indigo-100">
                            <Bot className="h-3.5 w-3.5" /> {compactHeader ? "Use AI" : "Hand back to AI"}
                          </button>
                        )}
                        {teamMembers.length > 0 && (
                          <button onClick={() => setShowAssignModal(true)} className="rounded-xl border border-slate-200 px-3 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-50">Assign</button>
                        )}
                        <button onClick={resolveChat} title="Resolve conversation" aria-label="Resolve conversation" className="flex items-center gap-1.5 rounded-xl border border-emerald-200 px-3 py-1.5 text-[12px] font-semibold text-emerald-700 hover:bg-emerald-50">
                          <CheckCircle2 className="h-3.5 w-3.5" /> {!compactHeader && "Resolve"}
                        </button>
                      </>
                    )}
                    <button onClick={() => setProfilePref(!showProfile)} aria-label="Toggle customer panel" title={showProfile ? "Hide customer details" : "Show customer details"}
                      className={cn("rounded-full p-2 transition", showProfile ? "bg-[#F3E8FF] text-[#6366F1]" : "bg-slate-50 text-slate-500 hover:bg-slate-100")}>
                      <UserIcon className="h-4 w-4" />
                    </button>
                  </div>
                </header>

                {/* Messages */}
                <div className="flex flex-1 flex-col-reverse gap-4 overflow-y-auto overflow-x-hidden bg-[#FAFAFA] p-6">
                  {messagesLoading && messages.length === 0 && (
                    <div className="space-y-4">
                      <Bone className="h-14 w-1/2 rounded-3xl" /><Bone className="ml-auto h-14 w-2/5 rounded-3xl" /><Bone className="h-20 w-3/5 rounded-3xl" />
                    </div>
                  )}
                  {!messagesLoading && messages.length === 0 && (
                    <div className="m-auto flex flex-col items-center text-slate-400">
                      <MessageSquare className="mb-3 h-10 w-10 text-slate-200" /><p className="text-[13px]">No messages yet.</p>
                    </div>
                  )}
                  {messages.map((msg) => {
                    const isCustomer = msg.sender_type === "customer"
                    const viewableImage = mediaSrc(msg.media_url)
                    return (
                      <div key={msg.id} className={cn("flex", isCustomer ? "justify-start" : "justify-end")}>
                        <div className={cn("max-w-[68%] px-4 py-3",
                          isCustomer ? "rounded-3xl rounded-tl-md border border-slate-200 bg-white text-slate-800 shadow-sm"
                            : msg.is_ai_generated ? "rounded-3xl rounded-tr-md border border-[#E0E7FF] bg-gradient-to-br from-[#F3E8FF] to-[#E0E7FF] text-[#3730A3] shadow-sm"
                              : "rounded-3xl rounded-tr-md bg-[#1E293B] text-white shadow-md",
                          msg._failed && "ring-2 ring-rose-300")}>
                          {!isCustomer && (
                            <div className={cn("mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider", msg.is_ai_generated ? "text-[#6366F1]" : "opacity-60")}>
                              {msg.is_ai_generated ? <><Bot className="h-3.5 w-3.5" /> Torcia AI</> : <><UserIcon className="h-3.5 w-3.5" /> {merchant?.business_name || "You"}</>}
                            </div>
                          )}
                          {msg.message_type === "image" && (
                            viewableImage ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={viewableImage} alt="Shared image" onClick={() => setZoomedImage(viewableImage)}
                                className="mb-2 max-h-[280px] max-w-full cursor-zoom-in rounded-xl object-cover" />
                            ) : (
                              <div className="mb-2 flex items-center gap-2 rounded-xl bg-black/5 px-3 py-2 text-[12px]"><ImageIcon className="h-4 w-4" /> Image (preview unavailable)</div>
                            )
                          )}
                          {msg.content && <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed">{msg.content}</p>}
                          <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] opacity-60">
                            {formatTime(msg.created_at)}
                            {!isCustomer && (msg._pending ? <Clock className="h-3 w-3" /> : !msg._failed && <CheckCheck className="h-3.5 w-3.5" />)}
                          </div>
                          {msg._failed && (
                            <div className="mt-2 flex items-center justify-between gap-3 border-t border-white/20 pt-2 text-[11px] text-rose-200">
                              <span className="flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> {msg._failed}</span>
                              <button onClick={() => retry(msg)} className="font-bold text-white underline">Retry</button>
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                  {hasOlder && (
                    <button onClick={loadOlder} disabled={loadingOlder} className="mx-auto rounded-full border border-slate-200 bg-white px-4 py-1.5 text-[12px] font-semibold text-slate-600 shadow-sm hover:bg-slate-50 disabled:opacity-50">
                      {loadingOlder ? "Loading…" : "Load older messages"}
                    </button>
                  )}
                </div>

                {/* Composer */}
                <footer className="shrink-0 space-y-2.5 border-t border-slate-100 bg-white p-4">
                  {windowClosed && (
                    <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
                      <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      This customer last messaged more than 24 hours ago. WhatsApp may block free-form replies until they message you again.
                    </div>
                  )}
                  {aiActive && (
                    <div className="flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-[12px] text-indigo-800">
                      <Bot className="h-3.5 w-3.5 shrink-0" /> Torcia AI is replying to this customer. Sending a message will take over the chat.
                    </div>
                  )}
                  <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
                    {QUICK_REPLIES.map((q) => (
                      <button key={q.label} onClick={() => { setMessageInput(q.text); textareaRef.current?.focus() }}
                        className="flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600">
                        <Zap className="h-3 w-3" /> {q.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-end gap-2 rounded-[20px] border border-slate-200 bg-slate-50 p-1.5 transition focus-within:border-indigo-300 focus-within:bg-white focus-within:ring-4 focus-within:ring-indigo-50">
                    <textarea
                      ref={textareaRef}
                      value={messageInput}
                      onChange={(e) => {
                        setMessageInput(e.target.value)
                        e.target.style.height = "auto"
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`
                      }}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend() } }}
                      placeholder="Write a reply…  (Enter to send, Shift+Enter for a new line)"
                      rows={1}
                      maxLength={4096}
                      aria-label="Reply message"
                      className="min-h-[42px] flex-1 resize-none bg-transparent px-3 py-2.5 text-[14px] text-slate-900 outline-none placeholder:text-slate-400"
                    />
                    <button onClick={handleSend} disabled={!messageInput.trim() || isSending} aria-label="Send"
                      className="m-0.5 rounded-full bg-[#1E293B] p-3 text-white transition hover:bg-slate-800 disabled:opacity-40">
                      {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    </button>
                  </div>
                </footer>
              </section>

              {/* Customer panel */}
              {showProfile && !profileInline && (
                <div className="absolute inset-0 z-10 rounded-[24px] bg-slate-900/10 backdrop-blur-[2px]" onClick={() => setProfilePref(false)} aria-hidden />
              )}
              {showProfile && (
                <aside style={{ width: PROFILE_W }}
                  className={cn("flex shrink-0 flex-col gap-4 overflow-y-auto pb-2 scrollbar-none",
                    !profileInline && "page-enter absolute bottom-0 right-0 top-0 z-20 max-w-[calc(100%-1rem)] rounded-[24px] bg-[#FAFAFA] p-2 shadow-2xl")}>
                  {!profileInline && (
                    <div className="flex items-center justify-between px-2 pt-1">
                      <span className="text-[13px] font-bold text-slate-700">Customer details</span>
                      <button onClick={() => setProfilePref(false)} aria-label="Close customer details" className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-600"><X className="h-4 w-4" /></button>
                    </div>
                  )}
                  <div className="flex flex-col items-center rounded-[24px] border border-slate-100 bg-white p-5 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
                    <div className="mb-3 flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-[#F3E8FF] text-[20px] font-bold text-[#6366F1]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {selectedChat.contact?.avatar_url ? <img src={selectedChat.contact.avatar_url} alt="" className="h-full w-full object-cover" /> : (selectedChat.contact?.name || "CU").substring(0, 2).toUpperCase()}
                    </div>
                    <h3 className="text-[15px] font-bold text-slate-900">{selectedChat.contact?.name || "Customer"}</h3>
                    <p className="mt-0.5 text-[13px] text-slate-500">{formatPhone(selectedChat.contact?.phone)}</p>
                    {selectedChat.contact?.address && (
                      <p className="mt-2 flex w-full items-start justify-center gap-1.5 rounded-lg bg-slate-50 px-3 py-1.5 text-[12px] text-slate-600">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" /><span className="line-clamp-2 text-left">{selectedChat.contact.address}</span>
                      </p>
                    )}
                    <div className="mt-4 grid w-full grid-cols-2 gap-2 border-t border-slate-100 pt-4 text-left">
                      <div><p className="text-[10px] font-bold uppercase text-slate-400">Orders</p><p className="text-[14px] font-bold text-slate-900">{customerOrders.length}</p></div>
                      <div><p className="text-[10px] font-bold uppercase text-slate-400">Spent</p>
                        <p className="text-[14px] font-bold text-slate-900">{formatMoney(customerOrders.filter((o) => ["paid", "processing", "shipped", "delivered"].includes(normalizeOrderStatus(o.status))).reduce((s, o) => s + Number(o.amount || 0), 0))}</p></div>
                    </div>
                  </div>

                  {/* Quick actions */}
                  <div className="rounded-[24px] border border-slate-100 bg-white p-4 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
                    <h3 className="mb-3 text-[13px] font-bold text-slate-900">Quick actions</h3>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { label: "Send QR", icon: CreditCard, onClick: () => setShowQRModal(true) },
                        { label: "Product", icon: Box, onClick: () => setShowProductModal(true) },
                        { label: "Ticket", icon: ClipboardList, onClick: () => { setTicketInput({ title: "", description: "", priority: "medium", order_id: customerOrders[0]?.id || "" }); setShowTicketModal(true) } },
                      ].map((a) => (
                        <button key={a.label} onClick={a.onClick}
                          className="flex flex-col items-center gap-1.5 rounded-2xl border border-slate-100 bg-slate-50 p-3 text-[11px] font-bold text-slate-600 transition hover:border-indigo-200 hover:bg-[#F3E8FF] hover:text-[#6366F1]">
                          <a.icon className="h-4 w-4" /> {a.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Orders */}
                  <div className="rounded-[24px] border border-slate-100 bg-white p-4 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-[13px] font-bold text-slate-900">Orders</h3>
                      {customerOrders.length > 0 && <a href="/dashboard/orders" className="text-[11px] font-semibold text-[#6366F1] hover:underline">View all</a>}
                    </div>
                    {customerOrders.length === 0 ? <p className="py-2 text-center text-[12px] text-slate-400">No orders yet.</p> : (
                      <div className="space-y-2">
                        {customerOrders.slice(0, 3).map((o) => {
                          const s = normalizeOrderStatus(o.status)
                          return (
                            <div key={o.id} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                              <div className="flex items-center justify-between">
                                <span className="font-mono text-[11px] font-bold text-slate-500">#{shortOrderId(o.id)}</span>
                                <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-bold text-slate-600 ring-1 ring-slate-200">{STATUS_META[s].short}</span>
                              </div>
                              <div className="mt-1.5 flex items-end justify-between gap-2">
                                <p className="truncate text-[11px] text-slate-600">{Array.isArray(o.items) && o.items.length ? o.items.map((i: any) => i.name).join(", ") : "No items"}</p>
                                <p className="shrink-0 text-[12px] font-bold text-slate-900">{formatMoney(o.amount)}</p>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* Tickets */}
                  <div className="rounded-[24px] border border-slate-100 bg-white p-4 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-[13px] font-bold text-slate-900">Tickets</h3>
                      <button aria-label="New ticket" onClick={() => { setTicketInput({ title: "", description: "", priority: "medium", order_id: customerOrders[0]?.id || "" }); setShowTicketModal(true) }}
                        className="rounded-lg bg-[#F3E8FF] p-1 text-[#6366F1] hover:bg-indigo-100"><Plus className="h-3.5 w-3.5" /></button>
                    </div>
                    {customerTickets.length === 0 ? <p className="py-2 text-center text-[12px] text-slate-400">No tickets.</p> : (
                      <div className="space-y-2">
                        {customerTickets.slice(0, 3).map((t) => (
                          <a key={t.id} href="/dashboard/tickets" className="block rounded-xl border border-slate-100 bg-slate-50/60 p-3 transition hover:border-indigo-200">
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-[10px] font-bold text-slate-500">#{t.id.substring(0, 8).toUpperCase()}</span>
                              <span className={cn("rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase",
                                t.status === "resolved" || t.status === "closed" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}>
                                {String(t.status).replace("_", " ")}
                              </span>
                            </div>
                            <p className="mt-1 truncate text-[12px] font-semibold text-slate-800">{t.title}</p>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </aside>
              )}
            </div>
          ) : singlePane ? null : (
            <div className="flex min-w-0 flex-1 flex-col items-center justify-center rounded-[24px] border border-slate-100 bg-white p-6 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
              <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-slate-50"><MessageSquare className="h-9 w-9 text-slate-300" /></div>
              <h2 className="mb-1.5 text-[19px] font-bold text-slate-900">Select a conversation</h2>
              <p className="max-w-sm text-[14px] text-slate-500">
                {counts.human_needed > 0 ? `${counts.human_needed} conversation${counts.human_needed > 1 ? "s" : ""} need${counts.human_needed > 1 ? "" : "s"} your attention.` : "Torcia AI is handling your customers. Pick a chat to review or reply."}
              </p>
              {counts.human_needed > 0 && (
                <button onClick={() => setSelectedFilter("human_needed")} className="mt-5 rounded-xl bg-rose-50 px-4 py-2 text-[13px] font-semibold text-rose-600 hover:bg-rose-100">Show chats that need attention</button>
              )}
            </div>
          )}
        </>
      )}

      {/* Product recommendation */}
      {showProductModal && selectedChat && (
        <Modal title="Recommend a product" icon={Box} onClose={() => { setShowProductModal(false); setSelectedProduct(null) }} width="w-[600px]">
          <div className="relative mb-4">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input autoFocus value={searchProductQuery} onChange={(e) => setSearchProductQuery(e.target.value)} placeholder="Search products…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-4 text-[13px] outline-none focus:ring-2 focus:ring-[#6366F1]" />
          </div>
          <div className="grid max-h-[50vh] grid-cols-2 gap-3 overflow-y-auto">
            {products.length === 0 && <div className="col-span-2 py-8 text-center text-[13px] text-slate-500">No products in your catalog yet. <a href="/dashboard/products" className="font-semibold text-[#6366F1]">Add products</a></div>}
            {products.filter((p) => p.name.toLowerCase().includes(searchProductQuery.toLowerCase())).map((p) => (
              <button key={p.id} onClick={() => setSelectedProduct(p)}
                className={cn("flex items-center gap-3 rounded-2xl border p-3 text-left transition",
                  selectedProduct?.id === p.id ? "border-[#6366F1] bg-indigo-50" : "border-slate-100 hover:border-indigo-200")}>
                <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.image_url ? <img src={p.image_url} alt="" className="h-full w-full object-cover" /> : <ImageIcon className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 text-slate-300" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-bold text-slate-900">{p.name}</p>
                  <p className="text-[12px] font-bold text-emerald-600">{formatMoney(p.price)}</p>
                  {p.in_stock === false && <p className="text-[10px] font-semibold text-rose-500">Out of stock</p>}
                </div>
              </button>
            ))}
          </div>
          <div className="mt-4 flex justify-end gap-3 border-t border-slate-100 pt-4">
            <button onClick={() => { setShowProductModal(false); setSelectedProduct(null) }} className="rounded-xl bg-slate-100 px-4 py-2 text-[13px] font-bold text-slate-600 hover:bg-slate-200">Cancel</button>
            <button disabled={!selectedProduct || isSending}
              onClick={async () => {
                const p = selectedProduct
                const caption = `${p.name}: ${formatMoney(p.price)}${p.product_tag ? ` (#${p.product_tag})` : ""}\nWould you like to order this? 😊`
                setShowProductModal(false); setSelectedProduct(null)
                const ok = await sendMessage(caption, p.image_url && p.image_url.startsWith("https://") ? p.image_url : undefined)
                if (ok) toast.success(`Sent ${p.name} to the customer`)
              }}
              className="rounded-xl bg-[#6366F1] px-4 py-2 text-[13px] font-bold text-white hover:bg-indigo-600 disabled:opacity-50">Send to customer</button>
          </div>
        </Modal>
      )}

      {/* Assign */}
      {showAssignModal && (
        <Modal title="Assign conversation" icon={UserCheck} onClose={() => setShowAssignModal(false)}>
          <div className="space-y-2">
            {teamMembers.map((tm) => (
              <button key={tm.id} onClick={() => assignTo(tm)}
                className="flex w-full items-center justify-between rounded-xl border border-slate-100 p-3 text-left transition hover:border-indigo-200 hover:bg-indigo-50">
                <div>
                  <p className="text-[13px] font-bold text-slate-900">{tm.name || tm.email}</p>
                  <p className="text-[11px] capitalize text-slate-500">{String(tm.role).replace("_", " ")}</p>
                </div>
                {selectedChat?.assigned_member_id === tm.id && <CheckCheck className="h-4 w-4 text-indigo-600" />}
              </button>
            ))}
          </div>
        </Modal>
      )}

      {/* Ticket */}
      {showTicketModal && (
        <Modal title="Create ticket" icon={ClipboardList} onClose={() => setShowTicketModal(false)}>
          <div className="space-y-4">
            <Field label="What's the issue?">
              <input autoFocus value={ticketInput.title} maxLength={120} onChange={(e) => setTicketInput({ ...ticketInput, title: e.target.value })} placeholder="e.g. Wrong size delivered"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-[13px] outline-none focus:ring-2 focus:ring-[#6366F1]" />
            </Field>
            <Field label="Details (optional)">
              <textarea value={ticketInput.description} maxLength={1000} rows={3} onChange={(e) => setTicketInput({ ...ticketInput, description: e.target.value })}
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-[13px] outline-none focus:ring-2 focus:ring-[#6366F1]" />
            </Field>
            <div className="flex gap-3">
              <Field label="Priority" className="flex-1">
                <select value={ticketInput.priority} onChange={(e) => setTicketInput({ ...ticketInput, priority: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] outline-none focus:ring-2 focus:ring-[#6366F1]">
                  <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
                </select>
              </Field>
              {customerOrders.length > 0 && (
                <Field label="Linked order" className="flex-1">
                  <select value={ticketInput.order_id} onChange={(e) => setTicketInput({ ...ticketInput, order_id: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] outline-none focus:ring-2 focus:ring-[#6366F1]">
                    <option value="">None</option>
                    {customerOrders.map((o) => <option key={o.id} value={o.id}>#{shortOrderId(o.id)} · {formatMoney(o.amount)}</option>)}
                  </select>
                </Field>
              )}
            </div>
            <p className="text-[11px] text-slate-500">The customer will get a WhatsApp message with the ticket reference.</p>
            <div className="flex gap-3">
              <button onClick={() => setShowTicketModal(false)} className="flex-1 rounded-xl bg-slate-100 py-2.5 text-[13px] font-bold text-slate-600 hover:bg-slate-200">Cancel</button>
              <button onClick={handleCreateTicket} disabled={!ticketInput.title.trim()} className="flex-1 rounded-xl bg-[#6366F1] py-2.5 text-[13px] font-bold text-white hover:bg-indigo-600 disabled:opacity-50">Create ticket</button>
            </div>
          </div>
        </Modal>
      )}

      {/* QR */}
      {showQRModal && selectedChat && (
        <Modal title="Send payment QR" icon={CreditCard} onClose={() => setShowQRModal(false)}>
          <div className="space-y-4">
            <Field label="Product or description" className="relative">
              <input value={qrRemarks} maxLength={60}
                onChange={(e) => { setQrRemarks(e.target.value); setShowQrProductSuggestions(true) }}
                onFocus={() => setShowQrProductSuggestions(true)} onBlur={() => setTimeout(() => setShowQrProductSuggestions(false), 150)}
                placeholder="Search a product or type a description"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[14px] outline-none focus:border-[#6366F1] focus:ring-2 focus:ring-indigo-100" />
              {showQrProductSuggestions && products.some((p) => p.name.toLowerCase().includes(qrRemarks.toLowerCase())) && (
                <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                  {products.filter((p) => p.name.toLowerCase().includes(qrRemarks.toLowerCase())).map((p) => (
                    <button key={p.id} onMouseDown={(e) => { e.preventDefault(); setQrRemarks(p.name); setQrAmount(String(p.price)); setShowQrProductSuggestions(false) }}
                      className="flex w-full items-center justify-between border-b border-slate-50 px-4 py-2.5 text-left last:border-0 hover:bg-slate-50">
                      <span className="text-[13px] font-semibold text-slate-900">{p.name}</span>
                      <span className="text-[12px] font-bold text-emerald-600">{formatMoney(p.price)}</span>
                    </button>
                  ))}
                </div>
              )}
            </Field>
            <Field label={`Amount (${currencyLabel()})`}>
              <input type="number" inputMode="numeric" min={1} max={1000000} value={qrAmount} onChange={(e) => setQrAmount(e.target.value)} placeholder="e.g. 1500"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[14px] outline-none focus:border-[#6366F1] focus:ring-2 focus:ring-indigo-100" />
            </Field>
            <p className="text-[11px] text-slate-500">An order is created and the payment is confirmed automatically once NepalPay receives it.</p>
            <div className="flex gap-3">
              <button onClick={() => setShowQRModal(false)} className="flex-1 rounded-xl bg-slate-100 py-3 text-[14px] font-bold text-slate-600 hover:bg-slate-200">Cancel</button>
              <button disabled={isSendingQR || !(Number(qrAmount) > 0)} onClick={sendQR}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#6366F1] py-3 text-[14px] font-bold text-white hover:bg-indigo-600 disabled:opacity-50">
                {isSendingQR ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Send className="h-4 w-4" /> Send QR</>}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {zoomedImage && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-6" onClick={() => setZoomedImage(null)}>
          <button onClick={() => setZoomedImage(null)} aria-label="Close" className="absolute right-6 top-6 rounded-full p-2 text-white/70 hover:bg-white/10 hover:text-white"><X className="h-8 w-8" /></button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoomedImage} alt="Enlarged" className="max-h-full max-w-full rounded-sm object-contain" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  )
}

function Modal({ title, icon: Icon, onClose, children, width = "w-[440px]" }: {
  title: string; icon: React.ElementType; onClose: () => void; children: React.ReactNode; width?: string
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px] animate-in fade-in duration-200" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className={cn("max-w-full rounded-[24px] border border-slate-100 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-200", width)}>
        <div className="mb-5 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-[17px] font-bold text-slate-900"><Icon className="h-5 w-5 text-[#6366F1]" /> {title}</h3>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="mb-1.5 block text-[12px] font-bold text-slate-700">{label}</label>
      {children}
    </div>
  )
}
