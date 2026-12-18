"use client"

import React, { useState } from "react"
import { merchantTypes } from "@/lib/business"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useMerchant } from "@/lib/merchant-context"
import { FEATURE_LABEL, readRestrictions, type Feature } from "@/lib/features"
import { createClient } from "@/lib/supabase/client"
import { NotificationsMenu } from "@/components/dashboard/notifications-menu"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  MessageSquare,
  ShoppingBag,
  CreditCard,
  Bot,
  BarChart3,
  Settings,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Bell,
  Search,
  Zap,
  Users,
  Package,
  UserPlus,
  Crown,
  Sparkles,
  LayoutDashboard,
  Megaphone,
  Ticket,
  ShieldCheck,
  Wallet,
  Plug,
  LifeBuoy,
  AlertTriangle,
  ArrowRight,
  ChevronsUpDown,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  BadgeCheck,
  Building2,
  Check,
  Loader2,
  Lock,
  Plus,
  Store,
  UserRound,
} from "lucide-react"
import { toast } from "sonner"
import { MAX_OWNED_STORES } from "@/lib/stores"
import { useAssistant } from "@/components/dashboard/help-assistant"

type SidebarItem = {
  href: string
  label: string
  icon: React.ElementType
  badge?: number
  roles?: string[] // which roles can see this item
  categories?: string[] // which categories can see this item
}

type SidebarSection = {
  section: string
  items: SidebarItem[]
}

const sidebarItems: SidebarSection[] = [
  {
    section: "Main",
    items: [
      { href: "/dashboard", label: "Overview", icon: LayoutDashboard, badge: 0, roles: ["admin", "sub_admin"] },
      { href: "/dashboard/inbox", label: "Inbox", icon: MessageSquare, badge: 0, roles: ["admin", "sub_admin"] },
      { href: "/dashboard/orders", label: "Orders", icon: ShoppingBag, badge: 0, roles: ["admin", "sub_admin", "order_manager"], categories: ["physical", "clothing", "digital", "other"] },
      { href: "/dashboard/invoices", label: "Invoices", icon: CreditCard, roles: ["admin", "sub_admin"], categories: ["consultancy", "hospitality"] },
      { href: "/dashboard/revenue", label: "Revenue", icon: BarChart3, roles: ["admin", "sub_admin"] },
      { href: "/dashboard/tickets", label: "Tickets", icon: Ticket, badge: 0, roles: ["admin", "sub_admin"] },
      { href: "/dashboard/contacts", label: "Customers", icon: Users, roles: ["admin", "sub_admin"] },
    ],
  },
  {
    section: "Commerce",
    items: [
      { href: "/dashboard/products", label: "Products", icon: Package, roles: ["admin", "sub_admin"], categories: ["physical", "clothing", "digital", "other"] },
      { href: "/dashboard/gift-codes", label: "Gift codes", icon: Ticket, roles: ["admin", "sub_admin"], categories: ["digital"] },
      { href: "/dashboard/broadcast", label: "Broadcasts", icon: Megaphone, roles: ["admin"] },
      { href: "/dashboard/automations", label: "Automations", icon: Zap, roles: ["admin", "sub_admin"] },
    ],
  },
  {
    section: "Settings",
    items: [
      { href: "/dashboard/ai-settings", label: "Torcia AI", icon: ({ className }: { className?: string }) => <img src="/torcia-icon.png" alt="" className={`${className || ""} object-contain`} />, roles: ["admin"] },
      { href: "/dashboard/channels", label: "Channels", icon: Plug, roles: ["admin", "sub_admin"] },
      { href: "/dashboard/payment-setup", label: "Payments", icon: Wallet, roles: ["admin", "sub_admin"] },
      { href: "/dashboard/team", label: "Team access", icon: UserPlus, roles: ["admin"] },
      { href: "/dashboard/billing", label: "Billing & usage", icon: CreditCard, roles: ["admin"] },
      { href: "/dashboard/settings", label: "Store settings", icon: Settings, roles: ["admin"] },
      { href: "/dashboard/support", label: "Help & support", icon: LifeBuoy, roles: ["admin", "sub_admin", "order_manager"] },
    ],
  },
]

export function DashboardSidebar({ isCollapsed, onToggle, mobileOpen, onMobileClose }: { isCollapsed?: boolean, onToggle?: (c: boolean) => void, mobileOpen?: boolean, onMobileClose?: () => void }) {
  const pathname = usePathname()
  const supabase = React.useMemo(() => createClient(), [])
  const { merchant, tier, role } = useMerchant()
  const [localCollapsed, setLocalCollapsed] = useState(false)
  // The narrow rail is a desktop option; on phones the menu always opens full width.
  const collapsed = (isCollapsed !== undefined ? isCollapsed : localCollapsed) && !mobileOpen
  const handleToggle = () => {
    if (onToggle) onToggle(!collapsed)
    else setLocalCollapsed(!collapsed)
  }

  const [unreadCount, setUnreadCount] = useState(0)

  React.useEffect(() => {
    if (!merchant) return
    const fetchUnread = async () => {
      const { data } = await supabase.from('conversations').select('unread_count').eq('merchant_id', merchant.id).gt('unread_count', 0)
      if (data) setUnreadCount(data.reduce((sum, conv) => sum + (conv.unread_count || 0), 0))
    }
    fetchUnread()
    const sub = supabase.channel(`sidebar_unread_${merchant.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations', filter: `merchant_id=eq.${merchant.id}` }, fetchUnread)
      .subscribe()
    return () => { supabase.removeChannel(sub) }
  }, [merchant, supabase])

  // Close the phone menu after navigating.
  React.useEffect(() => { onMobileClose?.() }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps

  const isActive = (href: string) => (href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(href))

  const types = merchantTypes(merchant)
  const filteredSections = sidebarItems
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => (!item.roles || item.roles.includes(role)) && (!item.categories || item.categories.some((c) => types.includes(c)))),
    }))
    .filter((section) => section.items.length > 0)

  return (
    <>
      <div onClick={onMobileClose} aria-hidden
        className={`fixed inset-0 z-40 bg-slate-900/25 backdrop-blur-[1px] transition-opacity lg:hidden ${mobileOpen ? "opacity-100" : "pointer-events-none opacity-0"}`} />
      <aside
        className={`fixed bottom-0 left-0 top-0 z-50 flex flex-col border-r border-slate-200 bg-white transition-[width,transform] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] ${
          collapsed ? "w-[72px]" : "w-[248px]"} ${mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full lg:translate-x-0"}`}
      >
        {/* Logo */}
        <div className={`flex h-16 shrink-0 items-center ${collapsed ? "justify-center" : "justify-between px-5"}`}>
          <Link href="/dashboard" className="flex items-center">
            {collapsed
              ? <img src="/torcia-icon.png" alt="Torcia" className="h-7 w-7 object-contain" />
              : <img src="/torcia-full.png" alt="Torcia" className="h-7 w-auto object-contain" />}
          </Link>
          {!collapsed && (
            <button onClick={mobileOpen ? onMobileClose : handleToggle} title={mobileOpen ? "Close menu" : "Collapse menu"} aria-label={mobileOpen ? "Close menu" : "Collapse menu"}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
              {mobileOpen ? <X className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          )}
        </div>

        {/* Store switcher */}
        <div className={collapsed ? "px-3 pb-2" : "px-3 pb-3"}>
          <StoreSwitcher collapsed={collapsed} />
        </div>

        {/* Navigation */}
        <nav className="scrollbar-none flex-1 space-y-5 overflow-y-auto px-3 py-2">
          {filteredSections.map((section, idx) => (
            <div key={section.section}>
              {idx !== 0 && (collapsed
                ? <div className="mx-3 mb-3 border-t border-slate-100" />
                : <p className="mb-1.5 px-2.5 text-[11px] font-medium text-slate-400">{section.section}</p>)}
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const active = isActive(item.href)
                  const badge = item.href === "/dashboard/inbox" ? unreadCount : item.badge
                  return (
                    <Link key={item.href} href={item.href} title={collapsed ? item.label : undefined}
                      className={`group relative flex items-center gap-2.5 rounded-lg text-[13px] font-medium transition-colors ${collapsed ? "h-10 justify-center" : "h-9 px-2.5"} ${
                        active ? "bg-indigo-50/80 text-slate-900" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"}`}>
                      {active && !collapsed && <span className="absolute -left-3 top-2 bottom-2 w-[3px] rounded-r-full bg-[#6366F1]" />}
                      <item.icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-[#6366F1]" : "text-slate-400 group-hover:text-slate-600"}`} />
                      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                      {badge !== undefined && badge > 0 && (collapsed
                        ? <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#6366F1] ring-2 ring-white" />
                        : <span className="min-w-[20px] rounded-full bg-[#6366F1] px-1.5 text-center text-[11px] font-semibold leading-5 text-white">{badge > 99 ? "99+" : badge}</span>)}
                    </Link>
                  )
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom */}
        <div className="shrink-0 space-y-2 border-t border-slate-100 p-3">
          {!collapsed && tier && merchant && role === "admin" && <PlanUsageCard merchant={merchant} tier={tier} />}
          <AccountMenu collapsed={collapsed} onNavigate={onMobileClose} />
          {collapsed && (
            <button onClick={handleToggle} title="Expand menu" aria-label="Expand menu"
              className="hidden h-10 w-full items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-50 hover:text-slate-700 lg:flex">
              <PanelLeftOpen className="h-[18px] w-[18px]" />
            </button>
          )}
        </div>
      </aside>
    </>
  )
}

export function DashboardTopbar({ onMenu }: { onMenu?: () => void }) {
  const { merchant } = useMerchant()
  const { open: helpOpen, setOpen: setHelpOpen } = useAssistant()
  const businessName = merchant?.business_name || "My Store"
  const pathname = usePathname()

  const crumb = (() => {
    if (pathname === "/dashboard") return "Overview"
    if (pathname.startsWith("/dashboard/account")) return "Your account"
    const all = sidebarItems.flatMap((s) => s.items).filter((i) => i.href !== "/dashboard")
    const hit = all.sort((a, b) => b.href.length - a.href.length).find((i) => pathname.startsWith(i.href))
    if (hit) return hit.label
    const last = pathname.split("/").filter(Boolean).pop() || ""
    return last.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")
  })()

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200/70 bg-white/85 px-4 backdrop-blur-xl sm:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <button onClick={onMenu} aria-label="Open menu" className="-ml-1 flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden">
          <Menu className="h-5 w-5" />
        </button>
        <nav className="flex min-w-0 items-center gap-1.5 text-[13px]">
          <span className="hidden truncate text-slate-400 sm:inline">{businessName}</span>
          <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-slate-300 sm:block" />
          <span className="truncate font-semibold text-slate-900">{crumb}</span>
        </nav>
      </div>

      <div className="flex items-center gap-2">
        <button onClick={() => setHelpOpen(!helpOpen)} aria-pressed={helpOpen}
          className={`flex h-9 items-center gap-2 lg:hidden rounded-full border px-3 text-[13px] font-medium transition ${helpOpen ? "border-indigo-200 bg-indigo-50 text-[#4F46E5]" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"}`}>
          <img src="/torcia-icon.png" alt="" className="h-4 w-4 object-contain" />
          <span className="hidden sm:inline">Ask Torcia AI</span>
        </button>
        <NotificationsMenu />

      </div>
    </header>
  )
}

const initialsOf = (s: string) => s.trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?"

function StoreTile({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-lg bg-indigo-50 font-bold text-[#6366F1] ring-1 ring-inset ring-indigo-100 ${size === "sm" ? "h-7 w-7 text-[11px]" : "h-8 w-8 text-[12px]"}`}>
      {initialsOf(name)}
    </span>
  )
}

/** Top-left switcher: the active store, every other store this login can open, and "Add a store". */
function StoreSwitcher({ collapsed }: { collapsed: boolean }) {
  const { merchant, tier, role, stores, switchStore } = useMerchant()
  const [q, setQ] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const name = merchant?.business_name || "My store"
  const owned = stores.filter((s) => s.access === "owner").length
  const shown = stores.filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()))
  const accessLabel: Record<string, string> = { owner: "Owner", admin: "Admin", sub_admin: "Sub-admin", order_manager: "Order manager" }

  const pick = async (id: string) => {
    if (id === merchant?.id) return
    setBusy(id)
    try { await switchStore(id) } catch (e) { toast.error((e as Error).message); setBusy(null) }
  }

  return (
    <DropdownMenu onOpenChange={(o) => { if (!o) setQ("") }}>
      <DropdownMenuTrigger asChild>
        <button type="button" title={collapsed ? name : undefined} aria-label="Switch store"
          className={`flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-white text-left transition hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-200 ${collapsed ? "justify-center p-1.5" : "px-2.5 py-2"}`}>
          <StoreTile name={name} />
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 truncate text-[13px] font-semibold text-slate-900">
                  <span className="truncate">{name}</span>
                  {merchant?.kyc_status === "approved" && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#6366F1]" />}
                </span>
                <span className="block truncate text-[11px] text-slate-500">{tier?.display_name ? `${tier.display_name} plan` : "Store"}{stores.length > 1 ? ` · ${stores.length} stores` : ""}</span>
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side={collapsed ? "right" : "bottom"} sideOffset={8} className="w-[284px] rounded-2xl p-1.5">
        <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 p-2.5">
          <StoreTile name={name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-slate-900">{name}</p>
            <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <span className={`h-1.5 w-1.5 rounded-full ${merchant?.suspended_at ? "bg-rose-500" : "bg-emerald-500"}`} />
              {merchant?.suspended_at ? "Suspended" : "Active"} · {tier?.display_name || "Free"} plan
            </p>
          </div>
        </div>

        {stores.length > 3 && (
          <div className="relative mt-1.5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Search stores"
              className="h-8 w-full rounded-full border border-slate-200 bg-slate-50 pl-8 pr-10 text-[12px] outline-none focus:border-indigo-300 focus:bg-white" />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">{stores.length}</span>
          </div>
        )}

        <DropdownMenuLabel className="px-2.5 pb-1 pt-2.5 text-[11px] font-medium text-slate-400">Your stores</DropdownMenuLabel>
        <div className="max-h-[240px] overflow-y-auto">
          {shown.map((st) => (
            <DropdownMenuItem key={st.id} onSelect={(e) => { e.preventDefault(); pick(st.id) }} className="gap-2.5 rounded-lg px-2 py-1.5">
              <StoreTile name={st.name} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-slate-800">{st.name}</span>
                <span className="block truncate text-[11px] text-slate-400">{accessLabel[st.access]} · {st.plan}</span>
              </span>
              {busy === st.id ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : st.id === merchant?.id && <Check className="h-4 w-4 text-[#6366F1]" />}
            </DropdownMenuItem>
          ))}
          {shown.length === 0 && <p className="px-2.5 py-2 text-[12px] text-slate-400">No store matches.</p>}
        </div>
        {owned < MAX_OWNED_STORES && (
          <DropdownMenuItem asChild className="gap-2.5 rounded-lg px-2 py-1.5">
            <Link href="/onboarding?new=1">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-dashed border-slate-300 text-slate-500"><Plus className="h-3.5 w-3.5" /></span>
              <span className="text-[13px] font-medium text-slate-700">Add a store</span>
            </Link>
          </DropdownMenuItem>
        )}

        {role === "admin" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild className="rounded-lg"><Link href="/dashboard/settings"><Building2 className="h-4 w-4" /> Store settings <ChevronRight className="ml-auto h-3.5 w-3.5 text-slate-300" /></Link></DropdownMenuItem>
            <DropdownMenuItem asChild className="rounded-lg"><Link href="/dashboard/team"><UserPlus className="h-4 w-4" /> Team access <ChevronRight className="ml-auto h-3.5 w-3.5 text-slate-300" /></Link></DropdownMenuItem>
            <DropdownMenuItem asChild className="rounded-lg"><Link href="/dashboard/billing"><CreditCard className="h-4 w-4" /> Billing & usage <ChevronRight className="ml-auto h-3.5 w-3.5 text-slate-300" /></Link></DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem asChild className="rounded-lg"><Link href="/dashboard/account?tab=stores"><Store className="h-4 w-4" /> Manage stores <ChevronRight className="ml-auto h-3.5 w-3.5 text-slate-300" /></Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Bottom-left account button: the signed-in person, their profile, security and sign out. */
function AccountMenu({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { user, role, merchant } = useMerchant()
  const { setOpen: setHelpOpen } = useAssistant()
  const router = useRouter()
  const fullName = String(user?.user_metadata?.full_name || "").trim()
  const email = user?.email || ""
  const label = fullName || email || "Your account"
  const photo = user?.user_metadata?.avatar_url as string | undefined
  const isOwner = !!user && merchant?.user_id === user.id
  const roleLabel = isOwner ? "Owner" : ({ admin: "Admin", sub_admin: "Sub-admin", order_manager: "Order manager" } as Record<string, string>)[role] || role

  const signOut = async () => {
    await createClient().auth.signOut()
    router.push("/auth/login")
    router.refresh()
  }

  const avatar = (sz: string) => photo
    ? <img src={photo} alt="" className={`${sz} shrink-0 rounded-full object-cover ring-1 ring-slate-200`} />
    : <span className={`${sz} flex shrink-0 items-center justify-center rounded-full bg-[#8B5CF6] text-[11px] font-bold text-white`}>{initialsOf(fullName || email.split("@")[0] || "?")}</span>

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Account menu" title={collapsed ? label : undefined}
          className={`flex w-full items-center gap-2.5 rounded-lg text-left transition hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-200 ${collapsed ? "h-10 justify-center" : "px-2 py-1.5"}`}>
          {avatar("h-8 w-8")}
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-slate-900">{label}</span>
                <span className="block truncate text-[11px] text-slate-500">{fullName ? email : roleLabel}</span>
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side={collapsed ? "right" : "top"} sideOffset={8} className="w-[264px] rounded-2xl p-1.5">
        <div className="flex items-center gap-2.5 px-2 py-2">
          {avatar("h-9 w-9")}
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-slate-900">{label}</p>
            <p className="truncate text-[11px] text-slate-500">{fullName ? email : `${roleLabel} · ${merchant?.business_name || ""}`}</p>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="rounded-lg"><Link href="/dashboard/account" onClick={onNavigate}><UserRound className="h-4 w-4" /> Profile</Link></DropdownMenuItem>
        <DropdownMenuItem asChild className="rounded-lg"><Link href="/dashboard/account?tab=security" onClick={onNavigate}><Lock className="h-4 w-4" /> Sign-in and security</Link></DropdownMenuItem>
        <DropdownMenuItem asChild className="rounded-lg"><Link href="/dashboard/account?tab=stores" onClick={onNavigate}><Store className="h-4 w-4" /> Your stores</Link></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => { setHelpOpen(true); onNavigate?.() }} className="rounded-lg">
          <img src="/torcia-icon.png" alt="" className="h-4 w-4 object-contain" /> Ask Torcia AI <span className="ml-auto text-[10px] text-slate-400">Ctrl J</span>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="rounded-lg"><Link href="/dashboard/support" onClick={onNavigate}><LifeBuoy className="h-4 w-4" /> Help & support</Link></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={signOut} className="rounded-lg text-rose-600 focus:bg-rose-50 focus:text-rose-600">
          <LogOut className="h-4 w-4 text-rose-500" /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const PLAN_CARD_KEY = "torcia:plan-card-dismissed-until"

/**
 * Compact plan + usage meter. Dismissing hides it for 7 days, but it comes back on its own when
 * AI replies or automated orders pass 80% of the limit, or a paid plan has ended.
 */
function PlanUsageCard({ merchant, tier }: { merchant: any; tier: any }) {
  const [hiddenUntil, setHiddenUntil] = useState<number | null>(null)
  const [ready, setReady] = useState(false)

  React.useEffect(() => {
    setHiddenUntil(Number(localStorage.getItem(PLAN_CARD_KEY)) || 0)
    setReady(true)
  }, [])

  const ai = { used: merchant.ai_replies_used || 0, limit: tier.max_ai_replies }
  const orders = { used: merchant.auto_orders_used || 0, limit: tier.max_auto_orders }
  const pct = (m: { used: number; limit: number }) => (m.limit > 0 ? Math.min(100, (m.used / m.limit) * 100) : 0)
  const aiPct = pct(ai)
  const orderPct = pct(orders)
  const lapsed = merchant.current_period_end && new Date(merchant.current_period_end).getTime() < Date.now()
  const urgent = lapsed || aiPct >= 80 || orderPct >= 80

  if (!ready) return null
  if (!urgent && hiddenUntil && hiddenUntil > Date.now()) return null

  const dismiss = () => {
    const until = Date.now() + 7 * 24 * 60 * 60 * 1000
    localStorage.setItem(PLAN_CARD_KEY, String(until))
    setHiddenUntil(until)
  }

  const bar = (label: string, m: { used: number; limit: number }, p: number) => (
    <div>
      <div className="mb-1 flex justify-between text-[11px] text-slate-500">
        <span>{label}</span>
        <span className="font-medium text-slate-700">{m.limit === -1 ? "Unlimited" : `${m.used.toLocaleString()} / ${m.limit.toLocaleString()}`}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${p >= 90 ? "bg-rose-500" : p >= 80 ? "bg-amber-400" : "bg-[#6366F1]"}`} style={{ width: m.limit === -1 ? "100%" : `${p}%`, opacity: m.limit === -1 ? 0.25 : 1 }} />
      </div>
    </div>
  )

  return (
    <div className="relative rounded-xl border border-slate-200 bg-slate-50/60 p-3">
      {!urgent && (
        <button onClick={dismiss} aria-label="Hide for a week" title="Hide for a week"
          className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-white hover:text-slate-700">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      <div className="mb-2.5 flex items-center gap-1.5">
        <Crown className="h-3.5 w-3.5 text-[#6366F1]" />
        <span className="text-[12px] font-semibold text-slate-900">{tier.display_name} plan</span>
      </div>
      {lapsed ? (
        <p className="mb-2.5 text-[12px] font-medium text-rose-600">Your plan has ended. Renew to restore your limits.</p>
      ) : (
        <div className="mb-2.5 space-y-2">
          {bar("AI replies", ai, aiPct)}
          {bar("Auto orders", orders, orderPct)}
        </div>
      )}
      {(tier.name !== "pro" || lapsed) && (
        <Link href="/dashboard/billing" className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#6366F1] hover:underline">
          {lapsed ? "Renew plan" : urgent ? "Upgrade now" : "View plans"} <ArrowRight className="h-3 w-3" />
        </Link>
      )}
    </div>
  )
}

/**
 * Shown on every dashboard page until an admin has verified the business (or while suspended).
 * The real enforcement is server-side; this tells the merchant why features are off.
 */
export function VerificationBanner() {
  return <><RestrictionBanner /><KycBanner /></>
}

/** Features Torcia staff switched off for this store, with their reason. */
function RestrictionBanner() {
  const { merchant } = useMerchant()
  const r = readRestrictions((merchant as any)?.restrictions)
  const off = (Object.keys(r) as Feature[])
  if (!merchant || merchant.suspended_at || off.length === 0) return null
  return (
    <div className="mx-4 mt-4 flex flex-wrap sm:mx-6 items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-medium text-rose-800">
      <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Torcia switched off {off.map((f) => FEATURE_LABEL[f]).join(", ")} on your store.{off.map((f) => r[f]?.reason ? ` ${FEATURE_LABEL[f]}: ${r[f]!.reason}.` : "").join("")}</span>
      </span>
      <Link href="/dashboard/support" className="flex shrink-0 items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-[12px] font-bold shadow-sm hover:shadow">Contact support <ArrowRight className="h-3.5 w-3.5" /></Link>
    </div>
  )
}

function KycBanner() {
  const { merchant, role } = useMerchant()
  const pathname = usePathname()
  if (!merchant || !("kyc_status" in merchant)) return null
  const suspended = !!merchant.suspended_at
  const status = merchant.kyc_status as string
  if (!suspended && status === "approved") return null
  // Verification only matters for dynamic QR, so that notice lives on the Payments page alone.
  // A suspension is shown everywhere.
  if (!suspended && !pathname.startsWith("/dashboard/payment-setup")) return null

  const copy = suspended
    ? { tone: "border-rose-200 bg-rose-50 text-rose-800", text: `Your account is suspended${merchant.suspension_reason ? `: ${merchant.suspension_reason}` : ""}. Torcia AI, payments and broadcasts are paused. Contact Torcia support.`, cta: null }
    : status === "pending"
      ? { tone: "border-amber-200 bg-amber-50 text-amber-800", text: "Your verification is under review. Automatic QR payments unlock once it's approved; until then Torcia AI sends your own payment QR.", cta: null }
      : status === "rejected" || status === "resubmit"
        ? { tone: "border-orange-200 bg-orange-50 text-orange-800", text: "Torcia needs changes to your business verification before automatic QR payments can be switched on.", cta: "Review verification" }
        : { tone: "border-indigo-200 bg-indigo-50 text-indigo-800", text: "Verify your business to unlock automatic QR payments confirmed by the bank. Everything else already works.", cta: "Start verification" }

  return (
    <div className={`mx-4 mt-4 flex flex-wrap sm:mx-6 items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-[13px] font-medium ${copy.tone}`}>
      <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {copy.text}</span>
      {copy.cta && role === "admin" && (
        <Link href="/dashboard/settings?tab=verification" className="flex shrink-0 items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-[12px] font-bold shadow-sm hover:shadow">
          {copy.cta} <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      )}
    </div>
  )
}
