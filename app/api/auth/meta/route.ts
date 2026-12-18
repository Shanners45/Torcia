import { NextResponse } from "next/server"
import crypto from "crypto"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { getEffectiveTier, withinLimit } from "@/lib/plan"
import { rateLimit } from "@/lib/security/rate-limit"
import { getMerchantAccess } from "@/lib/kyc"

const PLATFORMS = ["whatsapp", "instagram", "messenger"] as const
export const runtime = "nodejs"

const SCOPES: Record<(typeof PLATFORMS)[number], string> = {
  whatsapp: "whatsapp_business_management,whatsapp_business_messaging,business_management",
  instagram: "instagram_basic,instagram_manage_messages,pages_show_list,pages_manage_metadata,pages_messaging,business_management",
  messenger: "pages_show_list,pages_manage_metadata,pages_read_engagement,pages_messaging,business_management",
}

/**
 * Starts "connect a channel". Only store owners/admins may connect channels, the plan's channel
 * limit is checked up front, and a signed one-time `state` cookie protects the OAuth callback
 * against CSRF / account-linking attacks.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const requested = url.searchParams.get("type") || "whatsapp"
  const type = (PLATFORMS as readonly string[]).includes(requested) ? (requested as (typeof PLATFORMS)[number]) : "whatsapp"
  const back = (q: string) => NextResponse.redirect(`${url.origin}/dashboard/channels?${q}`)

  const session = await getMerchantSession()
  if (!session) return NextResponse.redirect(`${url.origin}/auth/login?next=/dashboard/channels`)
  if (session.role !== "owner" && session.role !== "admin") return back("error=OnlyAdminsCanConnect")
  const access = await getMerchantAccess(session.merchantId)
  if (!access.allowed) return back("error=AccountSuspended")
  if (!access.features.channels) return back("error=ChannelsRestricted")

  const rl = await rateLimit("meta-connect", session.user.id, 10, 600)
  if (!rl.ok) return back("error=TooManyAttempts")

  // Channel limit (reconnecting a channel you already have doesn't count).
  const [{ data: integrations }, tier] = await Promise.all([
    supabaseAdmin.from("integrations").select("platform, is_active").eq("merchant_id", session.merchantId),
    getEffectiveTier(session.merchantId),
  ])
  const others = (integrations || []).filter((i) => i.is_active !== false && i.platform !== type).length
  if (tier && !withinLimit(others, tier.max_channels)) return back("error=ChannelLimit")

  const secret = process.env.INTERNAL_API_SECRET
  if (!secret) return back("error=NotConfigured")
  const nonce = crypto.randomBytes(16).toString("hex")
  const state = `${type}.${nonce}`
  const sig = crypto.createHmac("sha256", secret).update(`${state}.${session.merchantId}`).digest("hex")

  const appId = process.env.META_APP_ID
  const redirectUri = `${url.origin}/api/auth/meta/callback`
  const isDev = process.env.NODE_ENV === "development"
  if (!appId && !isDev) return back("error=NotConfigured") // local dev uses the .env test number instead of Facebook login

  const target = isDev
    ? `${redirectUri}?state=${encodeURIComponent(state)}&code=dev_mock`
    : `https://www.facebook.com/v21.0/dialog/oauth?client_id=${appId}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}&response_type=code&scope=${SCOPES[type]}`

  const res = NextResponse.redirect(target)
  res.cookies.set("torcia_meta_oauth", `${state}.${sig}`, {
    httpOnly: true, secure: !isDev, sameSite: "lax", path: "/api/auth/meta", maxAge: 600,
  })
  return res
}
