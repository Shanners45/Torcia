import { NextResponse } from "next/server"
import { z } from "zod"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { listStoreAccess } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { audit } from "@/lib/security/audit"
import { BUSINESS_TYPES, COUNTRIES } from "@/lib/business"
import { COUNTRY_LOCALE } from "@/lib/locale"
import { ACTIVE_STORE_COOKIE, MAX_OWNED_STORES } from "@/lib/stores"

const COOKIE = { path: "/", sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 }

async function currentUser() {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

/** Every store this login can open, with its plan and the person's role in it. */
export async function GET() {
  const user = await currentUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const access = await listStoreAccess(user)
  if (!access.length) return NextResponse.json({ stores: [], maxOwned: MAX_OWNED_STORES })
  const { data } = await supabaseAdmin.from("merchants")
    .select("id, business_name, store_category, country, created_at, onboarding_completed_at, kyc_status, suspended_at, tier:subscription_tiers(display_name)")
    .in("id", access.map((a) => a.merchantId))
  const byId = new Map((data || []).map((m) => [m.id, m]))
  const stores = access.map((a) => {
    const m: any = byId.get(a.merchantId)
    return m && {
      id: m.id, name: m.business_name || "Untitled store", category: m.store_category, country: m.country, role: a.role,
      plan: m.tier?.display_name || "Free", createdAt: m.created_at, verified: m.kyc_status === "approved", suspended: !!m.suspended_at,
      setupDone: !("onboarding_completed_at" in m) || !!m.onboarding_completed_at,
    }
  }).filter(Boolean)
  return NextResponse.json({ stores, maxOwned: MAX_OWNED_STORES })
}

const NewStore = z.object({
  businessName: z.string().trim().min(2, "Enter the business name").max(100),
  country: z.string().trim().refine((c) => COUNTRIES.some((x) => x.name === c), "Pick a country"),
  phone: z.string().trim().regex(/^\+?[0-9\s-]{7,20}$/, "Enter a valid phone number"),
  category: z.enum(BUSINESS_TYPES.map((b) => b.id) as [string, ...string[]]),
  timezone: z.string().max(64).optional(),
})

/**
 * Creates a store owned by this login and makes it the active one. Plan, verification and limits
 * are set by the database trigger, never by the request.
 */
export async function POST(req: Request) {
  const user = await currentUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const rl = await rateLimit("store-create", user.id, 5, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const parsed = NewStore.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: Object.values(parsed.error.flatten().fieldErrors).flat()[0] || "Check the form." }, { status: 400 })
  const { businessName, country, phone, category, timezone } = parsed.data

  const { count } = await supabaseAdmin.from("merchants").select("id", { count: "exact", head: true }).eq("user_id", user.id)
  if ((count || 0) >= MAX_OWNED_STORES) {
    return NextResponse.json({ error: `You can own up to ${MAX_OWNED_STORES} stores. Contact support if you need more.` }, { status: 403 })
  }

  const currency = COUNTRIES.find((c) => c.name === country)?.currency || "USD"
  const fallbackTz = COUNTRY_LOCALE[country]?.timezone || "UTC"
  const tz = timezone && fallbackTz !== "UTC" && timezone.split("/")[0] === fallbackTz.split("/")[0] ? timezone : fallbackTz

  // The service role skips the database's default-setting trigger, so a new store starts here on the
  // same terms the trigger gives a browser-created one: Free plan, no usage, not verified.
  const { data: free } = await supabaseAdmin.from("subscription_tiers").select("id").eq("name", "starter").maybeSingle()
  const { data: store, error } = await supabaseAdmin.from("merchants").insert({
    user_id: user.id, business_name: businessName, email: user.email, phone, country, currency, timezone: tz,
    store_category: category, business_types: [category], planned_channels: [],
    subscription_tier_id: free?.id ?? null, subscription_status: "active",
    ai_replies_used: 0, auto_orders_used: 0, qr_generated_used: 0, vision_ai_used: 0, usage_reset_at: new Date().toISOString(),
    current_period_end: null, kyc_status: "not_submitted", kyc_approved_at: null, suspended_at: null, suspension_reason: null, rate_limits: {},
  }).select("id").single()
  if (error || !store) {
    console.error("[stores] create", error?.message)
    return NextResponse.json({ error: "Couldn't create the store. Try again." }, { status: 500 })
  }
  await audit({ merchantId: store.id, actorId: user.id, action: "store.created", details: { category, country }, req })

  const res = NextResponse.json({ id: store.id })
  res.cookies.set(ACTIVE_STORE_COOKIE, store.id, COOKIE)
  return res
}
