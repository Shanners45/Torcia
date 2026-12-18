import { NextResponse } from "next/server"
import { z } from "zod"
import { requireAdmin } from "@/lib/admin/auth"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { audit } from "@/lib/security/audit"

const Add = z.object({ email: z.string().trim().toLowerCase().email(), name: z.string().trim().min(2).max(80), role: z.enum(["super_admin", "admin", "finance", "support"]), code: z.string().optional() })
const Patch = z.object({ userId: z.string().uuid(), role: z.enum(["super_admin", "admin", "finance", "support"]).optional(), status: z.enum(["active", "blocked"]).optional(), code: z.string().optional() })

async function findUserByEmail(email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) return null
    const u = data.users.find((x) => (x.email || "").toLowerCase() === email)
    if (u) return u
    if (data.users.length < 1000) return null
  }
  return null
}

export async function GET() {
  const g = await requireAdmin("admins.manage")
  if (!g.ok) return g.res
  const { data } = await supabaseAdmin.from("platform_admins").select("user_id, email, name, role, status, created_at, last_seen_at").order("created_at")
  return NextResponse.json({ rows: data || [], me: g.admin.id })
}

/** Add a staff member. They must already have a Torcia login (or get an invite email). */
export async function POST(req: Request) {
  const p = Add.safeParse(await req.json().catch(() => null))
  if (!p.success) return NextResponse.json({ error: "Enter a name, a valid email and a role." }, { status: 400 })
  const g = await requireAdmin("admins.manage", { stepUp: true, stepUpCode: p.data.code })
  if (!g.ok) return g.res

  let user = await findUserByEmail(p.data.email)
  if (!user) {
    const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"
    const { data, error } = await supabaseAdmin.auth.admin.inviteUserByEmail(p.data.email, { redirectTo: `${site}/admin/login` })
    if (error || !data.user) return NextResponse.json({ error: "Couldn't invite that email." }, { status: 500 })
    user = data.user
  }
  const { error } = await supabaseAdmin.from("platform_admins").insert({ user_id: user.id, email: p.data.email, name: p.data.name, role: p.data.role, created_by: g.admin.id })
  if (error) return NextResponse.json({ error: error.code === "23505" ? "Already an admin." : "Couldn't add the admin." }, { status: 409 })
  await audit({ merchantId: null, actorId: g.admin.id, actorType: "admin", action: "admin.staff_added", details: { admin: g.admin.email, email: p.data.email, role: p.data.role }, req })
  return NextResponse.json({ ok: true })
}

/** Change a staff member's role or block them. Nobody can change themselves; one super admin must remain. */
export async function PATCH(req: Request) {
  const p = Patch.safeParse(await req.json().catch(() => null))
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  const g = await requireAdmin("admins.manage", { stepUp: true, stepUpCode: p.data.code })
  if (!g.ok) return g.res
  if (p.data.userId === g.admin.id) return NextResponse.json({ error: "You can't change your own access." }, { status: 403 })

  const { data: target } = await supabaseAdmin.from("platform_admins").select("role, status, email").eq("user_id", p.data.userId).maybeSingle()
  if (!target) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const demotingSuper = target.role === "super_admin" && ((p.data.role && p.data.role !== "super_admin") || p.data.status === "blocked")
  if (demotingSuper) {
    const { count } = await supabaseAdmin.from("platform_admins").select("user_id", { count: "exact", head: true }).eq("role", "super_admin").eq("status", "active")
    if ((count || 0) <= 1) return NextResponse.json({ error: "Keep at least one active super admin." }, { status: 409 })
  }
  const patch: Record<string, string> = {}
  if (p.data.role) patch.role = p.data.role
  if (p.data.status) patch.status = p.data.status
  await supabaseAdmin.from("platform_admins").update(patch).eq("user_id", p.data.userId)
  if (p.data.status === "blocked") await supabaseAdmin.auth.admin.signOut(p.data.userId).catch(() => {})
  await audit({ merchantId: null, actorId: g.admin.id, actorType: "admin", action: "admin.staff_changed", details: { admin: g.admin.email, target: target.email, ...patch }, req })
  return NextResponse.json({ ok: true })
}
