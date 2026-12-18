import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getMerchantSession, isAdminRole } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { generatePaymentQr, getProviderCreds, newOrderPaymentRef, PROVIDER_LABEL } from "@/lib/payments/providers"
import { getMerchantAccess } from "@/lib/kyc"

export const runtime = "nodejs"

// Test QR from Payments & KYC. Always uses the store's stored, encrypted credentials:
// raw bank credentials are never accepted from the browser.
const Body = z.object({
  provider: z.enum(["nepalpay", "fonepay"]),
  amount: z.coerce.number().int().positive().max(1_000_000),
  merchantId: z.string().uuid(),
})

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ success: false, message: "Enter a whole amount between Rs. 1 and Rs. 10,00,000." }, { status: 400 })
  const { provider, amount, merchantId } = parsed.data

  const session = await getMerchantSession(merchantId)
  if (!session) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  if (!isAdminRole(session.role)) return NextResponse.json({ success: false, message: "Only admins can generate test QRs." }, { status: 403 })
  const rl = await rateLimit("generate-qr", session.user.id, 5, 60)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const access = await getMerchantAccess(merchantId)
  if (!access.dynamicPayments) return NextResponse.json({ success: false, message: access.paymentsReason }, { status: 403 })
  const creds = await getProviderCreds(merchantId, provider)
  if (!creds) return NextResponse.json({ success: false, message: `${PROVIDER_LABEL[provider]} isn't connected yet.` }, { status: 400 })

  try {
    const qr = await generatePaymentQr(creds, amount, newOrderPaymentRef())
    return NextResponse.json({ success: true, image: `data:image/png;base64,${qr.png.toString("base64")}`, reference: qr.validationTraceId })
  } catch (e: any) {
    console.error("[TEST QR] failed:", e?.message)
    return NextResponse.json({ success: false, message: `${PROVIDER_LABEL[provider]} couldn't create a QR right now. Check the account in your ${PROVIDER_LABEL[provider]} portal and try again.` }, { status: 502 })
  }
}
