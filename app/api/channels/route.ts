import { NextResponse } from "next/server"
import crypto from "crypto"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { getMerchantAccess } from "@/lib/kyc"
import { getEffectiveTier, withinLimit } from "@/lib/plan"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { openSecret } from "@/lib/secrets"
import { audit } from "@/lib/security/audit"
import { inboxDomain } from "@/lib/channels/send"

export const runtime = "nodejs"
const GRAPH = "https://graph.facebook.com/v21.0"
const PLATFORMS = ["whatsapp", "messenger", "instagram", "email"] as const
type Platform = (typeof PLATFORMS)[number]

type Status = { platform: Platform; connected: boolean; status: "connected" | "reconnect" | "off"; label: string | null; connectedAt: string | null }

/** Live check against Meta: shows the number/page/account name and catches revoked or expired access. */
async function metaHealth(platform: Platform, row: any): Promise<{ label: string | null; ok: boolean }> {
  const token = openSecret(row.access_token)
  if (!token) return { label: null, ok: false }
  const path = platform === "whatsapp" ? `/${row.platform_id}?fields=display_phone_number,verified_name`
    : platform === "messenger" ? `/${row.platform_id}?fields=name`
    : `/${row.platform_id}?fields=username,name`
  try {
    const res = await fetch(`${GRAPH}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(6_000) })
    const d = await res.json().catch(() => ({}))
    if (d.error) return { label: null, ok: d.error.code !== 190 && d.error.code !== 10 && d.error.code !== 200 }
    const label = platform === "whatsapp" ? [d.display_phone_number, d.verified_name].filter(Boolean).join(" · ")
      : platform === "messenger" ? d.name : d.username ? `@${d.username}` : d.name
    return { label: label || null, ok: true }
  } catch {
    return { label: null, ok: true } // Meta unreachable: don't tell the merchant to reconnect
  }
}

/** Channels of the signed-in store, with live status. Tokens never leave the server. */
export async function GET() {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const [{ data: rows }, access] = await Promise.all([
    supabaseAdmin.from("integrations").select("platform, platform_id, access_token, is_active, created_at, updated_at").eq("merchant_id", session.merchantId),
    getMerchantAccess(session.merchantId),
  ])
  const domain = inboxDomain()
  const dev = process.env.NODE_ENV === "development"
  const channels: Status[] = await Promise.all(PLATFORMS.map(async (platform) => {
    const row = (rows || []).find((r) => r.platform === platform && r.is_active !== false)
    if (!row) return { platform, connected: false, status: "off" as const, label: null, connectedAt: null }
    if (platform === "email") {
      return { platform, connected: true, status: "connected" as const, label: domain ? `${row.platform_id}@${domain}` : row.platform_id, connectedAt: row.created_at }
    }
    const devNumber = dev && platform === "whatsapp" && row.platform_id === process.env.WHATSAPP_PHONE_NUMBER_ID
    const health = devNumber ? { label: "Test number (.env)", ok: true } : await metaHealth(platform, row)
    return { platform, connected: true, status: health.ok ? "connected" as const : "reconnect" as const, label: health.label, connectedAt: row.updated_at || row.created_at }
  }))
  return NextResponse.json({
    channels,
    canManage: session.role === "owner" || session.role === "admin",
    restricted: access.features.channels ? null : access.featureReasons.channels,
    config: {
      metaAppId: process.env.META_APP_ID || null,
      waConfigId: process.env.META_WA_CONFIG_ID || null,
      emailDomain: domain,
      dev,
    },
  })
}

/** Disconnect a channel: stops receiving and wipes the stored token. */
export async function DELETE(req: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role !== "owner" && session.role !== "admin") return NextResponse.json({ error: "Only the store owner or an admin can disconnect channels." }, { status: 403 })
  const platform = new URL(req.url).searchParams.get("platform") as Platform
  if (!PLATFORMS.includes(platform)) return NextResponse.json({ error: "Unknown channel" }, { status: 400 })
  const { error } = await supabaseAdmin.from("integrations").update({ is_active: false, access_token: "", refresh_token: null, updated_at: new Date().toISOString() })
    .eq("merchant_id", session.merchantId).eq("platform", platform)
  if (error) return NextResponse.json({ error: "Couldn't disconnect. Try again." }, { status: 500 })
  await audit({ merchantId: session.merchantId, actorId: session.user.id, action: "channel.disconnected", details: { platform }, req })
  return NextResponse.json({ ok: true })
}

/** Creates the store's own inbox email address (e.g. mystore-x7k2@inbox.torcia.tech). */
export async function POST(req: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role !== "owner" && session.role !== "admin") return NextResponse.json({ error: "Only the store owner or an admin can set up email." }, { status: 403 })
  const domain = inboxDomain()
  if (!domain || !process.env.RESEND_API_KEY) return NextResponse.json({ error: "Email isn't configured on the server yet." }, { status: 503 })
  const access = await getMerchantAccess(session.merchantId)
  if (!access.allowed) return NextResponse.json({ error: access.reason }, { status: 403 })
  if (!access.features.channels) return NextResponse.json({ error: access.featureReasons.channels }, { status: 403 })
  const rl = await rateLimit("email-address", session.user.id, 5, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const [{ data: rows }, tier, { data: merchant }] = await Promise.all([
    supabaseAdmin.from("integrations").select("id, platform, platform_id, is_active").eq("merchant_id", session.merchantId),
    getEffectiveTier(session.merchantId),
    supabaseAdmin.from("merchants").select("business_name").eq("id", session.merchantId).maybeSingle(),
  ])
  const existing = (rows || []).find((r) => r.platform === "email")
  if (existing && existing.is_active !== false) return NextResponse.json({ address: `${existing.platform_id}@${domain}` })
  const others = (rows || []).filter((r) => r.is_active !== false && r.platform !== "email").length
  if (tier && !withinLimit(others, tier.max_channels)) return NextResponse.json({ error: "Your plan's channel limit is reached. Upgrade in Billing to add email." }, { status: 402 })

  // Reactivate the old address if there was one, so customers' replies keep arriving.
  let slug = existing?.platform_id as string | undefined
  if (!slug) {
    const base = String(merchant?.business_name || "store").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "store"
    for (let i = 0; i < 5 && !slug; i++) {
      const candidate = `${base}-${crypto.randomBytes(3).toString("hex").slice(0, 4)}`
      const { data: clash } = await supabaseAdmin.from("integrations").select("id").eq("platform", "email").eq("platform_id", candidate).maybeSingle()
      if (!clash) slug = candidate
    }
    if (!slug) return NextResponse.json({ error: "Couldn't create an address. Try again." }, { status: 500 })
  }
  const row = { platform_id: slug, access_token: "-", is_active: true, updated_at: new Date().toISOString() }
  const { error } = existing
    ? await supabaseAdmin.from("integrations").update(row).eq("id", existing.id)
    : await supabaseAdmin.from("integrations").insert({ merchant_id: session.merchantId, platform: "email", ...row })
  if (error) return NextResponse.json({ error: "Couldn't create the address. Try again." }, { status: 500 })
  await audit({ merchantId: session.merchantId, actorId: session.user.id, action: "channel.connected", details: { platform: "email", address: `${slug}@${domain}` }, req })
  return NextResponse.json({ address: `${slug}@${domain}` })
}
