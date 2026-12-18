import { NextResponse } from "next/server"
import { sealSecret } from "@/lib/secrets"
import crypto from "crypto"
import { cookies } from "next/headers"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { audit } from "@/lib/security/audit"

export const runtime = "nodejs"
const GRAPH = "https://graph.facebook.com/v21.0"
const PLATFORMS = ["whatsapp", "instagram", "messenger"]

async function graph(path: string, token?: string) {
  const res = await fetch(`${GRAPH}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    signal: AbortSignal.timeout(15_000),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.error) throw new Error(json?.error?.message || `Graph ${res.status}`)
  return json
}

/**
 * OAuth callback for connecting WhatsApp / Instagram / Messenger.
 * - The `state` must match the signed, single-use cookie set by /api/auth/meta (CSRF protection).
 * - The caller must still be an owner/admin of the same store.
 * - Tokens are stored with the service role only (the browser can't read them).
 * - There is NO fallback to Torcia's own test credentials outside local development.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const back = (q: string) => {
    const res = NextResponse.redirect(`${url.origin}/dashboard/channels?${q}`)
    res.cookies.set("torcia_meta_oauth", "", { path: "/api/auth/meta", maxAge: 0 })
    return res
  }

  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state") || ""
  if (url.searchParams.get("error") || !code) return back("error=AccessDenied")

  const session = await getMerchantSession()
  if (!session) return NextResponse.redirect(`${url.origin}/auth/login?next=/dashboard/channels`)
  if (session.role !== "owner" && session.role !== "admin") return back("error=OnlyAdminsCanConnect")

  // Verify the signed state cookie.
  const secret = process.env.INTERNAL_API_SECRET || ""
  const cookie = (await cookies()).get("torcia_meta_oauth")?.value || ""
  const [cType, cNonce, cSig] = cookie.split(".")
  const expected = crypto.createHmac("sha256", secret).update(`${cType}.${cNonce}.${session.merchantId}`).digest("hex")
  const sigOk = !!secret && !!cSig && cSig.length === expected.length && crypto.timingSafeEqual(Buffer.from(cSig), Buffer.from(expected))
  if (!sigOk || state !== `${cType}.${cNonce}` || !PLATFORMS.includes(cType)) return back("error=InvalidState")
  const platform = cType

  const isDev = process.env.NODE_ENV === "development"
  const appId = process.env.META_APP_ID
  const appSecret = process.env.META_APP_SECRET

  let record: { platform_id: string; access_token: string; phone_number_id?: string | null; business_account_id?: string | null }
  try {
    if (code === "dev_mock") {
      if (!isDev) return back("error=InvalidState")
      // Local development only: use the developer's own test number from .env.
      record = {
        platform_id: process.env.WHATSAPP_PHONE_NUMBER_ID || `demo_${platform}_id`,
        access_token: process.env.META_ACCESS_TOKEN || "mock_oauth_token_for_testing",
        phone_number_id: platform === "whatsapp" ? process.env.WHATSAPP_PHONE_NUMBER_ID || null : null,
        business_account_id: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || null,
      }
    } else {
      if (!appId || !appSecret) return back("error=NotConfigured")
      const redirectUri = `${url.origin}/api/auth/meta/callback`
      const short = await graph(`/oauth/access_token?client_id=${appId}&redirect_uri=${encodeURIComponent(redirectUri)}&client_secret=${appSecret}&code=${encodeURIComponent(code)}`)
      const long = await graph(`/oauth/access_token?grant_type=fb_exchange_token&client_id=${appId}&client_secret=${appSecret}&fb_exchange_token=${short.access_token}`)
      const userToken: string = long.access_token || short.access_token

      if (platform === "whatsapp") {
        // Find the WhatsApp Business Account the merchant granted, then its phone number.
        const dbg = await graph(`/debug_token?input_token=${userToken}&access_token=${appId}|${appSecret}`)
        const scopes: any[] = dbg?.data?.granular_scopes || []
        const wabaId = scopes.find((s) => s.scope === "whatsapp_business_management")?.target_ids?.[0]
        if (!wabaId) return back("error=NoWhatsAppAccount")
        const phones = await graph(`/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name`, userToken)
        const phone = phones?.data?.[0]
        if (!phone?.id) return back("error=NoWhatsAppNumber")
        // Subscribe the app to this WABA's webhooks so customer messages reach Torcia.
        await fetch(`${GRAPH}/${wabaId}/subscribed_apps`, { method: "POST", headers: { Authorization: `Bearer ${userToken}` } }).catch(() => {})
        record = { platform_id: phone.id, access_token: userToken, phone_number_id: phone.id, business_account_id: wabaId }
      } else {
        const pages = await graph(`/me/accounts?fields=id,name,access_token,instagram_business_account`, userToken)
        const page = (pages?.data || []).find((p: any) => platform !== "instagram" || p.instagram_business_account) || null
        if (!page) return back(platform === "instagram" ? "error=NoInstagramAccount" : "error=NoFacebookPage")
        // Subscribe the Page to message webhooks (Messenger, and Instagram DMs through the linked Page).
        const sub = await fetch(`${GRAPH}/${page.id}/subscribed_apps?subscribed_fields=messages,messaging_postbacks`, {
          method: "POST", headers: { Authorization: `Bearer ${page.access_token}` }, signal: AbortSignal.timeout(15_000),
        }).then((r) => r.json()).catch(() => ({}))
        if (!sub?.success) console.warn("[META OAUTH] page webhook subscription failed:", sub?.error?.message)
        record = {
          platform_id: platform === "instagram" ? page.instagram_business_account.id : page.id,
          access_token: page.access_token,
          business_account_id: page.id,
        }
      }
    }
  } catch (e: any) {
    console.error("[META OAUTH] exchange failed:", e?.message)
    return back("error=OAuthFailed")
  }

  // Never let one store claim a number/page that another store already uses.
  const { data: taken } = await supabaseAdmin.from("integrations").select("merchant_id")
    .eq("platform", platform).eq("platform_id", record.platform_id).neq("merchant_id", session.merchantId).limit(1)
  if (taken && taken.length && code !== "dev_mock") return back("error=AlreadyConnectedElsewhere")

  const { data: existing } = await supabaseAdmin.from("integrations").select("id")
    .eq("merchant_id", session.merchantId).eq("platform", platform).maybeSingle()
  // Tokens are sealed (AES-256-GCM) before they touch the database.
  const row = { ...record, access_token: sealSecret(record.access_token), is_active: true, updated_at: new Date().toISOString() }
  const { error } = existing
    ? await supabaseAdmin.from("integrations").update(row).eq("id", existing.id)
    : await supabaseAdmin.from("integrations").insert({ merchant_id: session.merchantId, platform, ...row })
  if (error) {
    console.error("[META OAUTH] save failed:", error.message)
    return back("error=SaveFailed")
  }

  await audit({ merchantId: session.merchantId, actorId: session.user.id, action: "channel.connected", details: { platform, dev: code === "dev_mock" }, req: request })
  return back(`connected=${platform}`)
}
