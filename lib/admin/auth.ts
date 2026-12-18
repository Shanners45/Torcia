import crypto from "crypto"
import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { rateLimit } from "@/lib/security/rate-limit"
import { can, type AdminPermission, type AdminRole } from "./permissions"

/**
 * Torcia staff authentication (modelled on Byiora's admin):
 *  - the user must be an active row in platform_admins (service-role lookup),
 *  - two-factor is mandatory: an aal2 session, or a signed 7-day "trusted device" cookie bound to
 *    the admin's current authenticator,
 *  - sensitive actions need a fresh 6-digit code (step-up) every time,
 *  - every admin request is rate limited.
 * Emergency switch (lost phone): ADMIN_MFA_REQUIRED=false, then redeploy.
 */
export type AdminSession = { id: string; email: string; name: string; role: AdminRole }

const MFA_REQUIRED = process.env.ADMIN_MFA_REQUIRED !== "false"
const TRUST_COOKIE = "torcia_admin_trust"
const TRUST_DAYS = 7

function trustKey() {
  const s = process.env.INTERNAL_API_SECRET
  if (!s) throw new Error("INTERNAL_API_SECRET is required for admin sessions")
  return s
}
const signTrust = (userId: string, factorId: string, exp: number) =>
  crypto.createHmac("sha256", trustKey()).update(`torcia-admin-trusted-device:v1:${userId}:${factorId}:${exp}`).digest("hex")

async function loadAdmin(): Promise<{ admin: AdminSession; user: any; supabase: Awaited<ReturnType<typeof createServerSupabaseClient>> } | null> {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: row } = await supabaseAdmin.from("platform_admins").select("user_id, email, name, role, status").eq("user_id", user.id).maybeSingle()
  if (!row || row.status !== "active") return null
  return { admin: { id: row.user_id, email: row.email, name: row.name, role: row.role as AdminRole }, user, supabase }
}

async function mfaSatisfied(supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>, user: any) {
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal?.currentLevel === "aal2") return true
  const [exp, sig] = ((await cookies()).get(TRUST_COOKIE)?.value || "").split(".")
  if (!exp || !sig || !(Number(exp) > Date.now())) return false
  const factorId = user?.factors?.find((f: any) => f.factor_type === "totp" && f.status === "verified")?.id
  if (!factorId) return false
  const expected = Buffer.from(signTrust(user.id, factorId, Number(exp)), "hex")
  const provided = Buffer.from(sig, "hex")
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected)
}

/** Which sign-in step the current user still needs. Reveals nothing to non-admins. */
export async function adminStage(): Promise<{ stage: "none" | "enroll" | "verify" | "done"; admin?: AdminSession }> {
  const loaded = await loadAdmin()
  if (!loaded) return { stage: "none" }
  if (!MFA_REQUIRED || (await mfaSatisfied(loaded.supabase, loaded.user))) return { stage: "done", admin: loaded.admin }
  const { data: aal } = await loaded.supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  return { stage: aal?.nextLevel === "aal2" ? "verify" : "enroll" }
}

/** After a fresh 2FA login: remember this browser for TRUST_DAYS. */
export async function trustThisDevice() {
  const loaded = await loadAdmin()
  if (!loaded) return false
  const { data: aal } = await loaded.supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal?.currentLevel !== "aal2") return false
  const factorId = loaded.user.factors?.find((f: any) => f.factor_type === "totp" && f.status === "verified")?.id
  if (!factorId) return false
  const exp = Date.now() + TRUST_DAYS * 86_400_000
  ;(await cookies()).set(TRUST_COOKIE, `${exp}.${signTrust(loaded.user.id, factorId, exp)}`, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: TRUST_DAYS * 86_400,
  })
  return true
}

export async function forgetThisDevice() {
  ;(await cookies()).set(TRUST_COOKIE, "", { path: "/", maxAge: 0 })
}

/** Checks a fresh authenticator code for one sensitive action. Returns an error message or null. */
export async function verifyStepUp(adminId: string, code: unknown): Promise<string | null> {
  if (!MFA_REQUIRED) return null
  if (!/^\d{6}$/.test(String(code || ""))) return "Enter the 6-digit code from your authenticator app."
  const rl = await rateLimit("admin-step-up", adminId, 5, 900)
  if (!rl.ok) return "Too many codes tried. Wait 15 minutes."
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== adminId) return "Your session expired. Sign in again."
  const factorId = user.factors?.find((f) => f.factor_type === "totp" && f.status === "verified")?.id
  if (!factorId) return "Set up two-factor authentication first."
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: String(code) })
  return error ? "That code is wrong or expired. Use the newest code." : null
}

type Guard = { ok: true; admin: AdminSession } | { ok: false; res: Response }

/**
 * Guard for every /api/admin route. Mutations listed in STEP_UP pass `stepUp: true` and the code.
 */
export async function requireAdmin(perm: AdminPermission, opts: { stepUp?: boolean; stepUpCode?: unknown } = {}): Promise<Guard> {
  const loaded = await loadAdmin()
  if (!loaded) return { ok: false, res: NextResponse.json({ error: "Not authorised" }, { status: 401 }) }
  if (MFA_REQUIRED && !(await mfaSatisfied(loaded.supabase, loaded.user))) {
    return { ok: false, res: NextResponse.json({ error: "Two-factor authentication required", code: "MFA_REQUIRED" }, { status: 401 }) }
  }
  const { admin } = loaded
  if (!can(admin.role, perm)) return { ok: false, res: NextResponse.json({ error: "Your admin role can't do this." }, { status: 403 }) }

  const rl = await rateLimit("admin-api", admin.id, 300, 60)
  if (!rl.ok) return { ok: false, res: NextResponse.json({ error: "Too many requests. Slow down." }, { status: 429 }) }

  if (opts.stepUp) {
    const err = await verifyStepUp(admin.id, opts.stepUpCode)
    if (err) return { ok: false, res: NextResponse.json({ error: err, code: "STEP_UP" }, { status: 401 }) }
  }

  // Best effort: last seen, at most once a minute.
  const seenKey = await rateLimit("admin-seen", admin.id, 1, 60)
  if (seenKey.ok) supabaseAdmin.from("platform_admins").update({ last_seen_at: new Date().toISOString() }).eq("user_id", admin.id).then(() => {}, () => {})
  return { ok: true, admin }
}
