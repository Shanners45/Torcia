import { NextResponse } from "next/server"
import { z } from "zod"
import { rateLimit, clientIp, tooManyRequests } from "@/lib/security/rate-limit"
import { audit } from "@/lib/security/audit"
import { notifyAdmins } from "@/lib/notifications"

const Body = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(160),
  merchant: z.string().trim().min(2).max(200),
  details: z.string().trim().min(20, "Please describe what happened (20+ characters).").max(3000),
  proofUrl: z.string().trim().max(500).url().optional().or(z.literal("")),
  website: z.string().max(500).optional(), // honeypot: real people leave it empty; bots get a fake success
})

/** Public "report a merchant" form. Rate limited per IP; Torcia admins are emailed and it's logged. */
export async function POST(req: Request) {
  const ip = clientIp(req)
  const rl = await rateLimit("merchant-report", ip, 5, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: Object.values(parsed.error.flatten().fieldErrors).flat()[0] || "Please check the form." }, { status: 400 })
  }
  const r = parsed.data
  if (r.website) return NextResponse.json({ ok: true }) // bot: pretend success

  await audit({ merchantId: null, actorType: "user", action: "public.merchant_reported", details: { reporter: r.email, merchant: r.merchant, details: r.details.slice(0, 1000), proof: r.proofUrl || null }, req })
  await notifyAdmins(`Merchant report: ${r.merchant.slice(0, 60)}`, `From: ${r.name} <${r.email}>\n\n${r.details}${r.proofUrl ? `\n\nProof: ${r.proofUrl}` : ""}`, "/admin/audit")
  return NextResponse.json({ ok: true })
}
