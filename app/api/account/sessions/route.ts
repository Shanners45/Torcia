import { NextResponse } from "next/server"
import { z } from "zod"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"

const clientIp = (req: Request) =>
  req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null

/**
 * Your signed-in sessions. `sessions` is null until the account-security migration is applied;
 * the page then shows only this device.
 */
export async function GET(req: Request) {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { data, error } = await supabase.rpc("my_auth_sessions")
  return NextResponse.json({
    current: { ip: clientIp(req), userAgent: req.headers.get("user-agent") || "" },
    sessions: error ? null : data,
  })
}

/** Signs out one of your other devices. */
export async function DELETE(req: Request) {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const rl = await rateLimit("session-revoke", user.id, 20, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)
  const parsed = z.object({ id: z.string().uuid() }).safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid session" }, { status: 400 })
  const { data, error } = await supabase.rpc("revoke_my_session", { p_session: parsed.data.id })
  if (error) return NextResponse.json({ error: error.message.includes("this device") ? "Use Log out to end this device's session." : "Couldn't sign that device out." }, { status: 400 })
  return NextResponse.json({ ok: !!data })
}
