"use client"

import React, { createContext, useContext, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { LifeBuoy, LayoutDashboard, Store, ShieldCheck, CreditCard, Bell, ScrollText, UserCog, LogOut, Loader2, ExternalLink } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { can, ROLE_LABEL, type AdminPermission, type AdminRole } from "@/lib/admin/permissions"
import { cn } from "@/lib/utils"

type Admin = { id: string; email: string; name: string; role: AdminRole }
const AdminCtx = createContext<Admin | null>(null)
export const useAdmin = () => useContext(AdminCtx)

const NAV: { href: string; label: string; icon: React.ElementType; perm: AdminPermission }[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, perm: "overview.read" },
  { href: "/admin/merchants", label: "Merchants", icon: Store, perm: "merchants.read" },
  { href: "/admin/kyc", label: "KYC queue", icon: ShieldCheck, perm: "kyc.documents" },
  { href: "/admin/subscriptions", label: "Subscriptions", icon: CreditCard, perm: "subscriptions.read" },
  { href: "/admin/support", label: "Support", icon: LifeBuoy, perm: "support.read" },
  { href: "/admin/notifications", label: "Notifications", icon: Bell, perm: "notifications.send" },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText, perm: "audit.read" },
  { href: "/admin/admins", label: "Staff", icon: UserCog, perm: "admins.manage" },
]

/** Admin console frame. The session (role + 2FA) is checked on the server for every API call; this
 *  client check only decides what to render and sends signed-out staff to /admin/login. */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const pathname = usePathname()
  const [admin, setAdmin] = useState<Admin | null>(null)
  const [pending, setPending] = useState(0)

  useEffect(() => {
    fetch("/api/admin/session", { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (d.stage !== "done") router.replace(`/admin/login?next=${encodeURIComponent(pathname)}`)
      else setAdmin(d.admin)
    }).catch(() => router.replace("/admin/login"))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!admin) return
    const load = () => fetch("/api/admin/overview", { cache: "no-store" }).then((r) => r.json()).then((d) => setPending(d?.stats?.kyc_pending || 0)).catch(() => {})
    load()
    const t = setInterval(load, 60_000)
    return () => clearInterval(t)
  }, [admin])

  const signOut = async () => {
    await fetch("/api/admin/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "forget" }) })
    await supabase.auth.signOut()
    router.replace("/admin/login")
  }

  if (!admin) return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>

  const active = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname.startsWith(href))

  return (
    <AdminCtx.Provider value={admin}>
      <aside className="fixed inset-y-0 left-0 z-40 flex w-[232px] flex-col bg-slate-950 text-slate-300">
        <div className="flex h-16 items-center gap-2.5 px-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/torcia-icon.png" alt="" className="h-7 w-7 object-contain" />
          <span className="text-[15px] font-bold text-white">Torcia</span>
          <span className="rounded-md bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-300">Admin</span>
        </div>
        <nav className="flex-1 space-y-0.5 px-3 py-3">
          {NAV.filter((n) => can(admin.role, n.perm)).map((n) => (
            <Link key={n.href} href={n.href}
              className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-semibold transition",
                active(n.href) ? "bg-white/10 text-white" : "text-slate-400 hover:bg-white/5 hover:text-slate-200")}>
              <n.icon className="h-4 w-4" /> <span className="flex-1">{n.label}</span>
              {n.href === "/admin/kyc" && pending > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[10px] font-bold text-slate-950">{pending}</span>}
            </Link>
          ))}
        </nav>
        <div className="border-t border-white/5 p-3">
          <div className="mb-2 rounded-xl bg-white/5 px-3 py-2.5">
            <p className="truncate text-[13px] font-semibold text-white">{admin.name}</p>
            <p className="truncate text-[11px] text-slate-400">{admin.email}</p>
            <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-indigo-300">{ROLE_LABEL[admin.role]}</p>
          </div>
          <a href="/dashboard" className="flex items-center gap-2 rounded-xl px-3 py-2 text-[12px] font-semibold text-slate-400 hover:bg-white/5 hover:text-slate-200"><ExternalLink className="h-3.5 w-3.5" /> Merchant dashboard</a>
          <button onClick={signOut} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-[12px] font-semibold text-rose-300 hover:bg-rose-500/10"><LogOut className="h-3.5 w-3.5" /> Sign out</button>
        </div>
      </aside>
      <main className="ml-[232px] min-h-screen px-8 py-7">
        <div className="mx-auto max-w-[1280px]">{children}</div>
      </main>
    </AdminCtx.Provider>
  )
}
