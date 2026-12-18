import crypto from "crypto"
import { NextResponse } from "next/server"
import { runPlanExpiryJob } from "@/lib/jobs/plan-expiry"

export const runtime = "nodejs"

/**
 * Scheduled every hour (Railway/Render cron or any scheduler):
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://<app>/api/cron/plan-expiry
 * The secret is only accepted in a header (never a query string, which ends up in logs).
 */
function authorised(req: Request) {
  const secret = process.env.CRON_SECRET || ""
  if (secret.length < 24) return false
  const header = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || req.headers.get("x-cron-secret") || ""
  const a = Buffer.from(header), b = Buffer.from(secret)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

async function handle(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  try {
    return NextResponse.json({ ok: true, ...(await runPlanExpiryJob()) })
  } catch (e: any) {
    console.error("[CRON] plan-expiry failed:", e?.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}

export const GET = handle
export const POST = handle
