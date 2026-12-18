import { NextResponse } from "next/server"
import { getMerchantSession, isAdminRole } from "@/lib/supabase/require-merchant"
import { AUDIENCES, resolveAudience, type Audience } from "@/lib/broadcasts"

/** How many customers a broadcast audience would reach (opted-out contacts excluded). */
export async function GET(request: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!isAdminRole(session.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const type = new URL(request.url).searchParams.get("type") || "all"
  if (!(AUDIENCES as readonly string[]).includes(type)) return NextResponse.json({ error: "Unknown audience" }, { status: 400 })
  const list = await resolveAudience(session.merchantId, type as Audience)
  return NextResponse.json({ count: list.length })
}
