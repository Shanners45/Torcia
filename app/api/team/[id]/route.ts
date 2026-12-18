import { NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession, type MerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { audit } from "@/lib/security/audit"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const Patch = z.object({ role: z.enum(["admin", "sub_admin", "order_manager"]) })

/**
 * Loads the target member and checks the caller may manage them:
 *  - owner: anyone on the team
 *  - admin: sub-admins and order managers only (never other admins, never themselves)
 */
async function authorize(id: string): Promise<{ session: MerchantSession; member: any } | Response> {
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid member id" }, { status: 400 })
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role !== "owner" && session.role !== "admin") {
    return NextResponse.json({ error: "Only the store owner or an admin can manage the team." }, { status: 403 })
  }
  const rl = await rateLimit("team-manage", session.user.id, 60, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const { data: member } = await supabaseAdmin.from("team_members").select("*").eq("id", id).eq("merchant_id", session.merchantId).maybeSingle()
  if (!member) return NextResponse.json({ error: "Team member not found" }, { status: 404 })
  const isSelf = member.user_id === session.user.id || String(member.email).toLowerCase() === String(session.user.email || "").toLowerCase()
  if (isSelf) return NextResponse.json({ error: "You can't change your own access." }, { status: 403 })
  if (session.role === "admin" && member.role === "admin") {
    return NextResponse.json({ error: "Only the store owner can change another admin." }, { status: 403 })
  }
  return { session, member }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await authorize(id)
  if (auth instanceof Response) return auth
  const { session, member } = auth

  const parsed = Patch.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Choose a valid role." }, { status: 400 })
  const { role } = parsed.data
  if (role === "admin" && session.role !== "owner") {
    return NextResponse.json({ error: "Only the store owner can make someone an admin." }, { status: 403 })
  }
  if (role === member.role) return NextResponse.json({ member })

  const { data: updated, error } = await supabaseAdmin.from("team_members").update({ role }).eq("id", member.id)
    .select("id, name, email, role, status, created_at").single()
  if (error) return NextResponse.json({ error: "Couldn't update the role." }, { status: 500 })

  await audit({ merchantId: session.merchantId, actorId: session.user.id, action: "team.role_changed", details: { member_id: member.id, email: member.email, from: member.role, to: role }, req: request })
  return NextResponse.json({ member: updated })
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await authorize(id)
  if (auth instanceof Response) return auth
  const { session, member } = auth

  // Unassign their chats first so nothing points at a removed member.
  await supabaseAdmin.from("conversations").update({ assigned_member_id: null }).eq("assigned_member_id", member.id)
  const { error } = await supabaseAdmin.from("team_members").delete().eq("id", member.id)
  if (error) return NextResponse.json({ error: "Couldn't remove this team member." }, { status: 500 })

  await audit({ merchantId: session.merchantId, actorId: session.user.id, action: "team.member_removed", details: { member_id: member.id, email: member.email, role: member.role }, req: request })
  return NextResponse.json({ removed: true })
}
