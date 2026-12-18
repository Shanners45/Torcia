"use client"

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import { usePathname } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { setActiveLocale, storeLocale } from "@/lib/locale"
import { readActiveStoreCookie } from "@/lib/stores"

/** A store (organization) this login can open. */
export type StoreSummary = {
  id: string
  name: string
  plan: string
  /** "owner" for stores this login created, otherwise the team role. */
  access: "owner" | "admin" | "sub_admin" | "order_manager"
  verified: boolean
}

interface MerchantContext {
  user: any
  merchant: any
  tier: any
  /** Dashboard permission level: owners count as "admin". */
  role: string
  loading: boolean
  stores: StoreSummary[]
  /** Makes another store active. The page reloads so every screen starts clean on the new store. */
  switchStore: (id: string, to?: string) => Promise<void>
  refreshMerchant: () => Promise<void>
}

const MerchantCtx = createContext<MerchantContext>({
  user: null,
  merchant: null,
  tier: null,
  role: "admin",
  loading: true,
  stores: [],
  switchStore: async () => {},
  refreshMerchant: async () => {},
})

export const useMerchant = () => useContext(MerchantCtx)

export function MerchantProvider({ children }: { children: React.ReactNode }) {
  const supabase = useMemo(() => createClient(), [])
  const [user, setUser] = useState<any>(null)
  const [merchant, setMerchant] = useState<any>(null)
  const [tier, setTier] = useState<any>(null)
  const [role, setRole] = useState("admin")
  const [stores, setStores] = useState<StoreSummary[]>([])
  const [loading, setLoading] = useState(true)
  const pathname = usePathname()

  const fetchMerchant = useCallback(async () => {
    try {
      const { data: { user: authUser } } = await supabase.auth.getUser()
      setUser(authUser)

      if (!authUser) {
        if (pathname && !pathname.includes("/auth") && !pathname.includes("/onboarding") && pathname !== "/") {
          window.location.href = "/auth/login"
        }
        return
      }

      // Same order the server uses: owned stores (oldest first), then team memberships.
      const memberFilter = authUser.email ? `user_id.eq.${authUser.id},email.eq.${authUser.email}` : `user_id.eq.${authUser.id}`
      const [{ data: owned }, { data: memberships }] = await Promise.all([
        supabase.from("merchants").select("*, subscription_tier:subscription_tiers(*)").eq("user_id", authUser.id).order("created_at", { ascending: true }),
        supabase.from("team_members").select("role, merchant:merchants(*, subscription_tier:subscription_tiers(*))").eq("status", "active").or(memberFilter),
      ])

      const all: { row: any; access: StoreSummary["access"] }[] = (owned || []).map((row) => ({ row, access: "owner" as const }))
      for (const t of (memberships || []) as any[]) {
        if (t.merchant && !all.some((s) => s.row.id === t.merchant.id)) all.push({ row: t.merchant, access: t.role })
      }

      setStores(all.map(({ row, access }) => ({
        id: row.id, name: row.business_name || "Untitled store", plan: row.subscription_tier?.display_name || "Free", access, verified: row.kyc_status === "approved",
      })))

      if (all.length === 0) {
        // Signed in but no store yet: finish setting one up.
        if (pathname && !pathname.includes("/onboarding") && !pathname.includes("/auth")) window.location.href = "/onboarding"
        return
      }

      const wanted = readActiveStoreCookie()
      const active = all.find((s) => s.row.id === wanted) || all[0]
      setRole(active.access === "owner" ? "admin" : active.access)
      setActiveLocale(storeLocale(active.row))
      setMerchant(active.row)
      setTier(active.row.subscription_tier)
    } catch (err) {
      console.error("fetchMerchant error:", err)
    } finally {
      setLoading(false)
    }
  }, [supabase, pathname])

  const switchStore = useCallback(async (id: string, to = "/dashboard") => {
    const res = await fetch("/api/stores/switch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't switch store.")
    window.location.href = to
  }, [])

  useEffect(() => {
    fetchMerchant()
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => { fetchMerchant() })
    return () => subscription.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <MerchantCtx.Provider value={{ user, merchant, tier, role, loading, stores, switchStore, refreshMerchant: fetchMerchant }}>
      {children}
    </MerchantCtx.Provider>
  )
}
