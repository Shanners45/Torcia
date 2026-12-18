import { NextResponse } from "next/server"
import { z } from "zod"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { ACTIVE_STORE_COOKIE } from "@/lib/stores"

const Body = z.object({ id: z.string().uuid() })

/** Makes another store active for this browser, after checking this login still has access to it. */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Pick a store." }, { status: 400 })
  const session = await getMerchantSession(parsed.data.id)
  if (!session) return NextResponse.json({ error: "You don't have access to that store." }, { status: 403 })
  const res = NextResponse.json({ id: session.merchantId, role: session.role })
  res.cookies.set(ACTIVE_STORE_COOKIE, session.merchantId, {
    path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365,
  })
  return res
}
