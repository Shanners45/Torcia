import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import https from "node:https"
import { encrypt, parseJwt } from "@/lib/crypto"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession, isAdminRole } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { audit } from "@/lib/security/audit"
import { callPaymentProxy } from "@/lib/payment-proxy"
import { getMerchantAccess } from "@/lib/kyc"
import { supportsLocalQr } from "@/lib/business"

export const runtime = "nodejs"
const NEPALPAY_BASE = process.env.NEPALPAY_API_BASE || "https://business.nepalpay.com.np/backend/api"

const Connect = z.object({
  provider: z.enum(["nepalpay", "fonepay"]),
  username: z.string().trim().min(3).max(120),
  password: z.string().min(4).max(200),
  merchantId: z.string().uuid(),
})
const Disconnect = z.object({ provider: z.enum(["nepalpay", "fonepay"]), merchantId: z.string().uuid() })

function loginToNepalPay(username: string, password: string): Promise<any> {
  const url = new URL(`${NEPALPAY_BASE}/auth/signin`)
  const postData = JSON.stringify({ username: username.trim(), password: password.trim() })
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: url.hostname, path: url.pathname, method: "POST",
      headers: {
        "Content-Type": "application/json", "Content-Length": Buffer.byteLength(postData),
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", Accept: "application/json",
      },
      timeout: 15000,
      insecureHTTPParser: true, // NepalPay sends non-standard header characters
    } as any, (res) => {
      let data = ""
      res.on("data", (chunk) => (data += chunk))
      res.on("end", () => {
        try { resolve(JSON.parse(data.match(/\{[\s\S]*\}/)?.[0] || data)) } catch { reject(new Error("Invalid response from NepalPay")) }
      })
    })
    req.on("error", (err) => reject(new Error(`Cannot reach NepalPay: ${err.message}`)))
    req.on("timeout", () => { req.destroy(); reject(new Error("NepalPay timed out. Try again in a minute.")) })
    req.write(postData)
    req.end()
  })
}

async function authorize(merchantId: string) {
  const session = await getMerchantSession(merchantId)
  if (!session) return { error: NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 }) }
  if (!isAdminRole(session.role)) {
    return { error: NextResponse.json({ success: false, message: "Only the store owner or an admin can manage payment accounts." }, { status: 403 }) }
  }
  return { session }
}

/**
 * Connect a NepalPay or Fonepay merchant account. The login is verified with the provider first;
 * credentials are then stored AES-256-GCM encrypted and are never sent back to the browser.
 */
export async function POST(req: NextRequest) {
  const parsed = Connect.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ success: false, message: "Enter your username and password." }, { status: 400 })
  const { provider, username, password, merchantId } = parsed.data

  const auth = await authorize(merchantId)
  if (auth.error) return auth.error
  const session = auth.session!
  const access = await getMerchantAccess(merchantId)
  if (!access.dynamicPayments) return NextResponse.json({ success: false, message: access.paymentsReason }, { status: 403 })
  const { data: store } = await supabaseAdmin.from("merchants").select("country").eq("id", merchantId).maybeSingle()
  if (!supportsLocalQr(store?.country)) return NextResponse.json({ success: false, message: "Fonepay and NepalPay are only available for stores in Nepal." }, { status: 403 })
  const rl = await rateLimit("payment-connect", session.user.id, 5, 900)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  try {
    let merchantCode: string | null = null
    let accessToken: string | null = null
    let tokenExpiry: string | null = null

    if (provider === "nepalpay") {
      const login = await loginToNepalPay(username, password)
      if (login?.status !== "SUCCESS") {
        await audit({ merchantId, actorId: session.user.id, action: "payment.connect_failed", req, details: { provider } })
        return NextResponse.json({ success: false, message: "NepalPay didn't accept those details. Check your username and password." })
      }
      accessToken = login.data?.accessToken || null
      const decoded = accessToken ? parseJwt(accessToken) : null
      merchantCode = (decoded?.merchantCode as string) || null
      tokenExpiry = decoded?.exp ? new Date((decoded.exp as number) * 1000).toISOString() : null
    } else {
      const login = await callPaymentProxy("/api/fonepay/verify-login", { username: username.trim(), password }, 25_000)
      if (!login.success) {
        await audit({ merchantId, actorId: session.user.id, action: "payment.connect_failed", req, details: { provider } })
        return NextResponse.json({ success: false, message: /unreachable|not configured/i.test(login.message || "") ? "The payment service is offline. Try again shortly." : "Fonepay didn't accept those details. Use your Fonepay merchant portal login." })
      }
    }

    const { error } = await supabaseAdmin.from("payment_credentials").upsert({
      merchant_id: merchantId, provider,
      encrypted_username: encrypt(username.trim()), encrypted_password: encrypt(password.trim()),
      access_token: null, token_expires_at: null, merchant_code: merchantCode, // live bank sessions are never stored
      is_connected: true, last_login_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString(),
    }, { onConflict: "merchant_id,provider" })
    if (error) {
      console.error("[PAYMENT CONNECT] save failed:", error.message)
      return NextResponse.json({ success: false, message: "Couldn't save the connection securely. Try again." }, { status: 500 })
    }

    // If no provider is collecting yet, start collecting with this one.
    const { data: active } = await supabaseAdmin.from("payment_credentials").select("provider").eq("merchant_id", merchantId).eq("is_active", true)
    const makeActive = !active || active.length === 0 || active.every((a) => a.provider === provider)
    if (makeActive) await supabaseAdmin.from("payment_credentials").update({ is_active: true }).eq("merchant_id", merchantId).eq("provider", provider)

    await audit({ merchantId, actorId: session.user.id, action: "payment.credentials_connected", req, details: { provider, merchantCode } })
    return NextResponse.json({ success: true, provider, merchantCode, active: makeActive })
  } catch (e: any) {
    console.error("[PAYMENT CONNECT] error:", e?.message)
    return NextResponse.json({ success: false, message: e?.message?.includes("NepalPay") ? e.message : "Couldn't verify the account right now. Try again." }, { status: 502 })
  }
}

/** Disconnect: wipes the stored credentials for that provider. */
export async function DELETE(req: NextRequest) {
  const parsed = Disconnect.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ success: false, message: "Invalid request" }, { status: 400 })
  const { provider, merchantId } = parsed.data
  const auth = await authorize(merchantId)
  if (auth.error) return auth.error
  const { error } = await supabaseAdmin.from("payment_credentials")
    .update({ encrypted_username: null, encrypted_password: null, access_token: null, token_expires_at: null, is_connected: false, is_active: false, updated_at: new Date().toISOString() })
    .eq("merchant_id", merchantId).eq("provider", provider)
  if (error) return NextResponse.json({ success: false, message: "Couldn't disconnect." }, { status: 500 })
  await audit({ merchantId, actorId: auth.session!.user.id, action: "payment.credentials_removed", req, details: { provider } })
  return NextResponse.json({ success: true })
}
