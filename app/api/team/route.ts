import { NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { audit } from "@/lib/security/audit"
import { getEffectiveTier, withinLimit } from "@/lib/plan"
import { sendEmail } from "@/lib/email"

const TEAM_ROLES = ["admin", "sub_admin", "order_manager"] as const

const Invite = z.object({
  name: z.string().trim().min(2, "Enter their full name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(160),
  role: z.enum(TEAM_ROLES),
})

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!))

/**
 * Add a team member. Only the store owner or an admin can do this; only the owner can add admins.
 * The plan's team-member limit is enforced here (the browser can no longer write team_members).
 */
export async function POST(request: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role !== "owner" && session.role !== "admin") {
    return NextResponse.json({ error: "Only the store owner or an admin can manage the team." }, { status: 403 })
  }
  const rl = await rateLimit("team-invite", session.user.id, 20, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const parsed = Invite.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const first = Object.values(parsed.error.flatten().fieldErrors).flat()[0]
    return NextResponse.json({ error: first || "Invalid request" }, { status: 400 })
  }
  const { name, email, role } = parsed.data
  if (role === "admin" && session.role !== "owner") {
    return NextResponse.json({ error: "Only the store owner can add another admin." }, { status: 403 })
  }

  const { data: merchant } = await supabaseAdmin.from("merchants").select("id, business_name, email, user_id").eq("id", session.merchantId).single()
  if (!merchant) return NextResponse.json({ error: "Store not found" }, { status: 404 })
  if (email === String(session.user.email || "").toLowerCase() || email === String(merchant.email || "").toLowerCase()) {
    return NextResponse.json({ error: "That's the store owner's email." }, { status: 400 })
  }

  const { data: existing } = await supabaseAdmin.from("team_members").select("id, email").eq("merchant_id", merchant.id)
  if ((existing || []).some((m) => String(m.email).toLowerCase() === email)) {
    return NextResponse.json({ error: "This person is already on your team." }, { status: 409 })
  }
  const tier = await getEffectiveTier(merchant.id)
  if (tier && !withinLimit((existing || []).length, tier.max_team_members)) {
    return NextResponse.json({
      error: `Your ${tier.display_name} plan includes ${tier.max_team_members} team member${tier.max_team_members === 1 ? "" : "s"}. Upgrade to add more.`,
      code: "plan_limit",
    }, { status: 402 })
  }

  const { data: member, error } = await supabaseAdmin.from("team_members")
    .insert({ merchant_id: merchant.id, name, email, role, status: "active" })
    .select("id, name, email, role, status, created_at")
    .single()
  if (error || !member) {
    console.error("[TEAM] insert failed:", error?.message)
    return NextResponse.json({ error: "Couldn't add this team member." }, { status: 500 })
  }

  await audit({ merchantId: merchant.id, actorId: session.user.id, action: "team.member_added", details: { member_id: member.id, email, role }, req: request })

  const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"
  const roleLabel = { admin: "Admin", sub_admin: "Sub-admin", order_manager: "Order manager" }[role]
  const store = esc(merchant.business_name || "a store")
  const mail = await sendEmail({
    to: email,
    subject: `You've been added to ${merchant.business_name || "a store"} on Torcia`,
    html: `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#f8fafc;padding:32px 16px">
      <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px 32px">
        <div style="font-size:20px;font-weight:800;color:#6366F1;margin-bottom:16px">Torcia</div>
        <p style="font-size:15px;color:#0f172a">Hi ${esc(name)},</p>
        <p style="font-size:14px;color:#475569;line-height:1.6">You now have <strong>${roleLabel}</strong> access to <strong>${store}</strong>'s Torcia dashboard.
        Sign in (or create an account) with <strong>${esc(email)}</strong> to get started.</p>
        <p style="margin:24px 0"><a href="${site}/auth/login?next=/dashboard" style="background:#6366F1;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700;font-size:14px">Open the dashboard</a></p>
        <p style="font-size:12px;color:#94a3b8">Not expecting this? You can ignore this email.</p>
      </div></div>`,
  }).catch(() => ({ ok: false }))

  return NextResponse.json({ member, emailed: "ok" in mail ? mail.ok : false })
}
