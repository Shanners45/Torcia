import { NextResponse } from "next/server"
import { z } from "zod"
import crypto from "crypto"
import { requireAdmin } from "@/lib/admin/auth"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { notifyMerchant } from "@/lib/notifications"
import { audit } from "@/lib/security/audit"
import { runPlanExpiryJob } from "@/lib/jobs/plan-expiry"

const Broadcast = z.object({
  segment: z.enum(["all", "kyc_not_submitted", "kyc_pending", "kyc_approved", "plan_starter", "plan_plus", "plan_pro", "expiring_7d", "lapsed"]),
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().max(2000).optional(),
  severity: z.enum(["info", "success", "warning", "critical"]).default("info"),
  email: z.boolean().default(false),
})

/** Notifications sent by admins (newest first). */
export async function GET() {
  const g = await requireAdmin("notifications.send")
  if (!g.ok) return g.res
  const { data } = await supabaseAdmin.from("merchant_notifications")
    .select("id, title, severity, kind, emailed, read_at, created_at, merchant:merchants(id, business_name)")
    .order("created_at", { ascending: false }).limit(100)
  return NextResponse.json({ rows: data || [] })
}

/** Broadcast to a merchant segment, or run the plan-expiry reminders now. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null)

  if (body?.action === "run_plan_expiry") {
    const g = await requireAdmin("notifications.broadcast")
    if (!g.ok) return g.res
    const result = await runPlanExpiryJob()
    await audit({ merchantId: null, actorId: g.admin.id, actorType: "admin", action: "admin.plan_expiry_run", details: { admin: g.admin.email, ...result }, req })
    return NextResponse.json(result)
  }

  const g = await requireAdmin("notifications.broadcast")
  if (!g.ok) return g.res
  const p = Broadcast.safeParse(body)
  if (!p.success) return NextResponse.json({ error: Object.values(p.error.flatten().fieldErrors).flat()[0] || "Invalid request" }, { status: 400 })
  const { segment, ...msg } = p.data

  let q = supabaseAdmin.from("merchants").select("id, tier:subscription_tiers!inner(name, price_npr)").is("suspended_at", null).limit(10000)
  const now = new Date().toISOString()
  if (segment.startsWith("kyc_")) q = q.eq("kyc_status", segment.slice(4))
  if (segment.startsWith("plan_")) q = q.eq("tier.name", segment.slice(5))
  if (segment === "expiring_7d") q = q.gte("current_period_end", now).lte("current_period_end", new Date(Date.now() + 7 * 86_400_000).toISOString())
  if (segment === "lapsed") q = q.lt("current_period_end", now).gt("tier.price_npr", 0)
  const { data: targets, error } = await q
  if (error) return NextResponse.json({ error: "Couldn't load the segment." }, { status: 500 })
  if (msg.email && (targets?.length || 0) > 2000) return NextResponse.json({ error: "Email broadcasts are limited to 2,000 merchants at a time." }, { status: 400 })

  const batch = crypto.randomUUID()
  let sent = 0
  for (const t of targets || []) {
    if (await notifyMerchant({ merchantId: t.id, kind: "admin_broadcast", dedupeKey: `broadcast:${batch}`, createdBy: g.admin.id, ...msg })) sent++
  }
  await audit({ merchantId: null, actorId: g.admin.id, actorType: "admin", action: "admin.broadcast_sent", details: { admin: g.admin.email, segment, title: msg.title, email: msg.email, sent }, req })
  return NextResponse.json({ sent })
}
