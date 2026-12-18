import { NextResponse, after } from "next/server"
import { openSecret } from "@/lib/secrets"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { audit } from "@/lib/security/audit"
import { sendWhatsAppTemplate } from "@/lib/whatsapp"
import { AUDIENCES, firstName, resolveAudience, templateNameFor, templateVariables, type Audience } from "@/lib/broadcasts"
import { getMerchantAccess } from "@/lib/kyc"
import { checkMerchantLimit } from "@/lib/merchant-limits"

export const runtime = "nodejs"
const GRAPH = "https://graph.facebook.com/v21.0"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ACTIONS = ["submit", "refresh", "send"] as const

/**
 * Broadcast workflow, server-side only:
 *   submit  - create the WhatsApp message template with Meta (status -> pending_approval)
 *   refresh - ask Meta whether the template was approved or rejected
 *   send    - send the approved template to the audience (owner/admin only, once)
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await params
  if (!UUID.test(id) || !(ACTIONS as readonly string[]).includes(action)) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role !== "owner" && session.role !== "admin") {
    return NextResponse.json({ error: "Only the store owner or an admin can run broadcasts." }, { status: 403 })
  }
  const rl = await rateLimit(`broadcast-${action}`, session.user.id, action === "send" ? 5 : 30, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  if (action !== "refresh") {
    const access = await getMerchantAccess(session.merchantId)
    if (!access.allowed) return NextResponse.json({ error: access.reason }, { status: 403 })
    if (!access.features.broadcasts) return NextResponse.json({ error: access.featureReasons.broadcasts }, { status: 403 })
  }
  if (action === "send" && !(await checkMerchantLimit(session.merchantId, "broadcasts_per_day")).ok) {
    return NextResponse.json({ error: "You've reached today's broadcast limit for your plan." }, { status: 429 })
  }

  const { data: campaign } = await supabaseAdmin.from("broadcast_campaigns").select("*").eq("id", id).eq("merchant_id", session.merchantId).maybeSingle()
  if (!campaign) return NextResponse.json({ error: "Campaign not found" }, { status: 404 })

  const { data: wa } = await supabaseAdmin.from("integrations").select("access_token, business_account_id, is_active")
    .eq("merchant_id", session.merchantId).eq("platform", "whatsapp").maybeSingle()
  const waToken = openSecret(wa?.access_token)
  if (!wa || !waToken || wa.is_active === false) {
    return NextResponse.json({ error: "Connect your WhatsApp Business number first (Inbox → WhatsApp → Connect)." }, { status: 400 })
  }
  const metaFetch = async (path: string, init?: RequestInit) => {
    const res = await fetch(`${GRAPH}${path}`, { ...init, headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json", ...(init?.headers || {}) }, signal: AbortSignal.timeout(15_000) })
    const json = await res.json().catch(() => ({}))
    if (!res.ok || json.error) throw new Error(json?.error?.error_user_msg || json?.error?.message || `Meta error ${res.status}`)
    return json
  }

  try {
    if (action === "submit") {
      if (!["draft", "rejected"].includes(campaign.status)) return NextResponse.json({ error: "This campaign was already submitted." }, { status: 409 })
      if (!wa.business_account_id) return NextResponse.json({ error: "Reconnect WhatsApp so Torcia can see your WhatsApp Business Account." }, { status: 400 })
      const body = String(campaign.message_template || "").trim()
      if (body.length < 10 || body.length > 1024) return NextResponse.json({ error: "The message must be 10–1024 characters." }, { status: 400 })
      const vars = templateVariables(body)
      if (vars.some((n, i) => n !== i + 1)) return NextResponse.json({ error: "Number variables in order: {{1}}, {{2}}…" }, { status: 400 })

      const name = templateNameFor(campaign.name, campaign.id)
      const created = await metaFetch(`/${wa.business_account_id}/message_templates`, {
        method: "POST",
        body: JSON.stringify({
          name, category: "MARKETING", language: "en",
          components: [{ type: "BODY", text: body, ...(vars.length ? { example: { body_text: [vars.map((n) => (n === 1 ? "Sita" : `value${n}`))] } } : {}) }],
        }),
      })
      const status = String(created.status || "PENDING").toUpperCase()
      await supabaseAdmin.from("broadcast_campaigns").update({
        meta_template_id: created.id, status: status === "APPROVED" ? "approved" : status === "REJECTED" ? "rejected" : "pending_approval",
        audience_filter: { ...(campaign.audience_filter || {}), template_name: name, language: "en" },
      }).eq("id", campaign.id)
      await audit({ merchantId: session.merchantId, actorId: session.user.id, action: "broadcast.submitted", details: { campaign_id: campaign.id, template: name }, req: request })
      return NextResponse.json({ status: status.toLowerCase() })
    }

    if (action === "refresh") {
      if (!campaign.meta_template_id) return NextResponse.json({ error: "Submit the campaign to Meta first." }, { status: 400 })
      const t = await metaFetch(`/${campaign.meta_template_id}?fields=status,rejected_reason`)
      const s = String(t.status || "").toUpperCase()
      const next = s === "APPROVED" ? "approved" : s === "REJECTED" ? "rejected" : "pending_approval"
      if (["pending_approval", "approved", "rejected"].includes(campaign.status) && next !== campaign.status) {
        await supabaseAdmin.from("broadcast_campaigns").update({ status: next }).eq("id", campaign.id)
      }
      return NextResponse.json({ status: next, reason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null })
    }

    // send
    if (campaign.status !== "approved") return NextResponse.json({ error: "Only campaigns approved by Meta can be sent." }, { status: 409 })
    const audienceType = (campaign.audience_filter?.type || "all") as Audience
    if (!(AUDIENCES as readonly string[]).includes(audienceType)) return NextResponse.json({ error: "Unknown audience" }, { status: 400 })
    const templateName = campaign.audience_filter?.template_name || templateNameFor(campaign.name, campaign.id)
    const language = campaign.audience_filter?.language || "en"
    const audience = await resolveAudience(session.merchantId, audienceType)
    if (audience.length === 0) return NextResponse.json({ error: "No customers match this audience yet." }, { status: 400 })

    // Claim the campaign atomically so a double click can't send it twice.
    const { data: claimed } = await supabaseAdmin.from("broadcast_campaigns")
      .update({ status: "sending", total_recipients: audience.length, sent_at: new Date().toISOString() })
      .eq("id", campaign.id).eq("status", "approved").select("id").maybeSingle()
    if (!claimed) return NextResponse.json({ error: "This campaign is already being sent." }, { status: 409 })

    await supabaseAdmin.from("broadcast_recipients").insert(audience.map((c) => ({ campaign_id: campaign.id, contact_id: c.id, status: "pending" })))
    await audit({ merchantId: session.merchantId, actorId: session.user.id, action: "broadcast.sent", details: { campaign_id: campaign.id, recipients: audience.length }, req: request })

    const vars = templateVariables(String(campaign.message_template || ""))
    after(async () => {
      let delivered = 0
      for (const c of audience) {
        const params = vars.map((n) => (n === 1 ? firstName(c.name) : ""))
        const r = await sendWhatsAppTemplate(session.merchantId, c.phone, templateName, language, params)
        if (r.ok) delivered++
        await supabaseAdmin.from("broadcast_recipients")
          .update(r.ok ? { status: "sent", sent_at: new Date().toISOString() } : { status: "failed", error: r.error.slice(0, 300) })
          .eq("campaign_id", campaign.id).eq("contact_id", c.id)
        await new Promise((res) => setTimeout(res, 120)) // stay well under WhatsApp's per-second limits
      }
      await supabaseAdmin.from("broadcast_campaigns").update({ status: "sent", delivered_count: delivered }).eq("id", campaign.id)
    })
    return NextResponse.json({ status: "sending", recipients: audience.length })
  } catch (e: any) {
    console.error(`[BROADCAST] ${action} failed:`, e?.message)
    return NextResponse.json({ error: `Meta said: ${String(e?.message || "request failed").slice(0, 200)}` }, { status: 502 })
  }
}
