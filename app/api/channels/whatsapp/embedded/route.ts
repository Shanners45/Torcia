import { NextResponse } from "next/server"
import crypto from "crypto"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { getMerchantAccess } from "@/lib/kyc"
import { getEffectiveTier, withinLimit } from "@/lib/plan"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { sealSecret } from "@/lib/secrets"
import { audit } from "@/lib/security/audit"

export const runtime = "nodejs"
const GRAPH = "https://graph.facebook.com/v21.0"

const Body = z.object({
  code: z.string().min(10).max(2000),
  wabaId: z.string().regex(/^\d{5,25}$/),
  phoneNumberId: z.string().regex(/^\d{5,25}$/),
})

async function graph(path: string, init: RequestInit & { token?: string } = {}) {
  const { token, ...rest } = init
  const res = await fetch(`${GRAPH}${path}`, {
    ...rest,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(rest.body ? { "Content-Type": "application/json" } : {}) },
    signal: AbortSignal.timeout(20_000),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.error) throw Object.assign(new Error(json?.error?.message || `Graph ${res.status}`), { code: json?.error?.code })
  return json
}

/**
 * Finishes WhatsApp Embedded Signup. The browser runs Meta's popup (FB.login with our config ID),
 * then posts the one-time code plus the WhatsApp Business Account and phone number IDs that Meta
 * reported. We trust the IDs only if the exchanged token was actually granted access to them.
 */
export async function POST(req: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role !== "owner" && session.role !== "admin") return NextResponse.json({ error: "Only the store owner or an admin can connect channels." }, { status: 403 })
  const access = await getMerchantAccess(session.merchantId)
  if (!access.allowed) return NextResponse.json({ error: access.reason }, { status: 403 })
  if (!access.features.channels) return NextResponse.json({ error: access.featureReasons.channels }, { status: 403 })
  const rl = await rateLimit("wa-embedded", session.user.id, 6, 600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "WhatsApp setup didn't finish. Please try again." }, { status: 400 })
  const { code, wabaId, phoneNumberId } = parsed.data

  const appId = process.env.META_APP_ID
  const appSecret = process.env.META_APP_SECRET
  if (!appId || !appSecret) return NextResponse.json({ error: "WhatsApp connections aren't configured on the server yet." }, { status: 503 })

  // Channel limit (reconnecting WhatsApp doesn't count).
  const [{ data: integrations }, tier] = await Promise.all([
    supabaseAdmin.from("integrations").select("platform, is_active").eq("merchant_id", session.merchantId),
    getEffectiveTier(session.merchantId),
  ])
  const others = (integrations || []).filter((i) => i.is_active !== false && i.platform !== "whatsapp").length
  if (tier && !withinLimit(others, tier.max_channels)) return NextResponse.json({ error: "Your plan's channel limit is reached. Upgrade in Billing to connect another channel." }, { status: 402 })

  try {
    // 1. Exchange the code for a business integration token (no expiry, scoped to this business).
    const tokenRes = await graph(`/oauth/access_token?client_id=${appId}&client_secret=${encodeURIComponent(appSecret)}&code=${encodeURIComponent(code)}`)
    const token: string = tokenRes.access_token
    if (!token) throw new Error("No access token")

    // 2. The token must cover the WABA the browser reported.
    const dbg = await graph(`/debug_token?input_token=${encodeURIComponent(token)}&access_token=${appId}|${encodeURIComponent(appSecret)}`)
    const scopes: any[] = dbg?.data?.granular_scopes || []
    const allowedWabas = new Set(scopes.filter((s) => s.scope === "whatsapp_business_management" || s.scope === "whatsapp_business_messaging").flatMap((s) => s.target_ids || []))
    if (dbg?.data?.app_id !== appId || (allowedWabas.size > 0 && !allowedWabas.has(wabaId))) {
      return NextResponse.json({ error: "That WhatsApp account wasn't shared with Torcia. Please try again." }, { status: 403 })
    }

    // 3. The phone number must belong to that WABA.
    const phones = await graph(`/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name`, { token })
    const phone = (phones?.data || []).find((p: any) => p.id === phoneNumberId)
    if (!phone) return NextResponse.json({ error: "That phone number isn't in the WhatsApp account you shared." }, { status: 400 })

    // 4. One number can only serve one Torcia store.
    const { data: taken } = await supabaseAdmin.from("integrations").select("merchant_id")
      .eq("platform", "whatsapp").eq("platform_id", phoneNumberId).neq("merchant_id", session.merchantId).limit(1)
    if (taken && taken.length) return NextResponse.json({ error: "That number is already connected to another Torcia store." }, { status: 409 })

    // 5. Receive this WABA's messages, and register the number for the Cloud API with a two-step PIN.
    await graph(`/${wabaId}/subscribed_apps`, { method: "POST", token })
    const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0")
    await graph(`/${phoneNumberId}/register`, { method: "POST", token, body: JSON.stringify({ messaging_product: "whatsapp", pin }) })
      .catch((e) => console.warn("[WA SIGNUP] register:", e?.message)) // already registered numbers return an error; that's fine

    const row = {
      platform_id: phoneNumberId,
      phone_number_id: phoneNumberId,
      business_account_id: wabaId,
      access_token: sealSecret(token),
      refresh_token: sealSecret(pin), // WhatsApp two-step verification PIN, sealed (needed to re-register the number)
      is_active: true,
      updated_at: new Date().toISOString(),
    }
    const { data: existing } = await supabaseAdmin.from("integrations").select("id").eq("merchant_id", session.merchantId).eq("platform", "whatsapp").maybeSingle()
    const { error } = existing
      ? await supabaseAdmin.from("integrations").update(row).eq("id", existing.id)
      : await supabaseAdmin.from("integrations").insert({ merchant_id: session.merchantId, platform: "whatsapp", ...row })
    if (error) throw new Error(error.message)

    await audit({ merchantId: session.merchantId, actorId: session.user.id, action: "channel.connected", details: { platform: "whatsapp", method: "embedded_signup", number: phone.display_phone_number }, req })
    return NextResponse.json({ ok: true, number: phone.display_phone_number, name: phone.verified_name })
  } catch (e: any) {
    console.error("[WA SIGNUP] failed:", e?.message)
    return NextResponse.json({ error: "Couldn't finish connecting WhatsApp. Please try again." }, { status: 502 })
  }
}
