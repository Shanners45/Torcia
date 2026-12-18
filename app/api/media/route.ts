import { NextResponse } from "next/server"
import { z } from "zod"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { signMediaRefs } from "@/lib/media"

const Body = z.object({ refs: z.array(z.string().max(300)).max(100) })

/** Exchanges chat-media references for 10-minute links. Only the store's own files are signed. */
export async function POST(req: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const rl = await rateLimit("media-sign", session.user.id, 120, 60)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  const urls = await signMediaRefs(session.merchantId, parsed.data.refs)
  return NextResponse.json({ urls }, { headers: { "Cache-Control": "private, no-store" } })
}
