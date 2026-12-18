import { NextResponse } from "next/server"
import { adminStage, forgetThisDevice, trustThisDevice } from "@/lib/admin/auth"
import { rateLimit, clientIp, tooManyRequests } from "@/lib/security/rate-limit"

/** Admin sign-in state: none (not staff) | enroll (set up 2FA) | verify (enter code) | done. */
export async function GET(req: Request) {
  const rl = await rateLimit("admin-session", clientIp(req), 60, 60)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)
  const { stage, admin } = await adminStage()
  return NextResponse.json({ stage, admin: admin || null })
}

/** { action: "trust" } after a fresh 2FA code; { action: "forget" } on sign-out. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}))
  if (body?.action === "forget") { await forgetThisDevice(); return NextResponse.json({ ok: true }) }
  if (body?.action === "trust") return NextResponse.json({ ok: await trustThisDevice() })
  return NextResponse.json({ error: "Unknown action" }, { status: 400 })
}
