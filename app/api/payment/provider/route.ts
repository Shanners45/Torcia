import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession, isAdminRole } from "@/lib/supabase/require-merchant"
import { audit } from "@/lib/security/audit"
import { getMerchantAccess } from "@/lib/kyc"

const Body = z.object({ merchantId: z.string().uuid(), provider: z.enum(["nepalpay", "fonepay"]).nullable() })

/**
 * Chooses which connected account collects customer payments. Exactly one provider is active at
 * a time (or none, which pauses QR payments), so there is never doubt about where money goes.
 */
export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ success: false, message: "Invalid request" }, { status: 400 })
  const { merchantId, provider } = parsed.data

  const session = await getMerchantSession(merchantId)
  if (!session) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  if (!isAdminRole(session.role)) return NextResponse.json({ success: false, message: "Only admins can change how customers pay." }, { status: 403 })

  if (provider) {
    const access = await getMerchantAccess(merchantId)
    if (!access.dynamicPayments) return NextResponse.json({ success: false, message: access.paymentsReason }, { status: 403 })
    const { data: creds } = await supabaseAdmin.from("payment_credentials").select("encrypted_username, is_connected")
      .eq("merchant_id", merchantId).eq("provider", provider).maybeSingle()
    if (!creds?.encrypted_username) return NextResponse.json({ success: false, message: "Connect this account first." }, { status: 400 })
  }

  await supabaseAdmin.from("payment_credentials").update({ is_active: false }).eq("merchant_id", merchantId).neq("provider", provider || "__none__")
  if (provider) await supabaseAdmin.from("payment_credentials").update({ is_active: true }).eq("merchant_id", merchantId).eq("provider", provider)

  await audit({ merchantId, actorId: session.user.id, action: "payment.collection_provider_changed", req, details: { provider } })
  return NextResponse.json({ success: true, provider })
}
