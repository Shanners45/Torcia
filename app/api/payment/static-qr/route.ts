import { NextResponse } from "next/server"
import crypto from "crypto"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession, isAdminRole } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { audit } from "@/lib/security/audit"
import { parseStoreProfile, serializeStoreProfile } from "@/lib/store-settings"
import { ensureStaticQrBucket, getStaticQrConfig, STATIC_QR_BUCKET, STATIC_QR_MAX_BYTES, STATIC_QR_TYPES } from "@/lib/payments/static-qr"

export const runtime = "nodejs"

async function auth() {
  const session = await getMerchantSession()
  if (!session) return { res: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) }
  if (!isAdminRole(session.role)) return { res: NextResponse.json({ error: "Only the store owner or an admin can change payment details." }, { status: 403 }) }
  return { session }
}

/** Real image check (magic bytes), not just the browser-reported type. */
function sniff(buf: Buffer): string | null {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png"
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg"
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp"
  return null
}

async function saveConfig(merchantId: string, patch: Record<string, unknown> | null) {
  const { data } = await supabaseAdmin.from("merchant_settings").select("id, ai_system_prompt").eq("merchant_id", merchantId).maybeSingle()
  const profile = parseStoreProfile(data?.ai_system_prompt)
  const next = { ...profile, staticQr: patch ? ({ ...(profile.staticQr || {}), ...patch } as any) : null }
  const payload = { ai_system_prompt: serializeStoreProfile(next), updated_at: new Date().toISOString() }
  return data
    ? supabaseAdmin.from("merchant_settings").update(payload).eq("id", data.id)
    : supabaseAdmin.from("merchant_settings").insert({ merchant_id: merchantId, ...payload })
}

/** Current static QR with a 5-minute preview link. */
export async function GET() {
  const a = await auth()
  if (a.res) return a.res
  const qr = await getStaticQrConfig(a.session!.merchantId)
  if (!qr) return NextResponse.json({ qr: null })
  const { data } = await supabaseAdmin.storage.from(STATIC_QR_BUCKET).createSignedUrl(qr.path, 300)
  return NextResponse.json({ qr: { label: qr.label, accountName: qr.accountName, note: qr.note, url: data?.signedUrl || null } })
}

/** Upload or replace the QR (multipart: file?, label, accountName, note). */
export async function POST(req: Request) {
  const a = await auth()
  if (a.res) return a.res
  const { merchantId, user } = a.session!
  const rl = await rateLimit("static-qr", user.id, 10, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const form = await req.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: "Invalid upload." }, { status: 400 })
  const clean = (k: string, max: number) => String(form.get(k) || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max)
  const fields = { label: clean("label", 60), accountName: clean("accountName", 100), note: clean("note", 300) }
  if (!fields.accountName) return NextResponse.json({ error: "Enter the account name customers will see." }, { status: 400 })

  const file = form.get("file")
  let pathPatch: Record<string, string> = {}
  if (file && typeof file !== "string") {
    if (file.size > STATIC_QR_MAX_BYTES) return NextResponse.json({ error: "The QR image must be 2 MB or smaller." }, { status: 400 })
    const buf = Buffer.from(await file.arrayBuffer())
    const mime = sniff(buf)
    if (!mime || !STATIC_QR_TYPES[mime]) return NextResponse.json({ error: "Upload a PNG, JPG or WebP image of your QR." }, { status: 400 })
    await ensureStaticQrBucket()
    const path = `${merchantId}/${crypto.randomUUID()}.${STATIC_QR_TYPES[mime]}`
    const { error } = await supabaseAdmin.storage.from(STATIC_QR_BUCKET).upload(path, buf, { contentType: mime, upsert: false })
    if (error) return NextResponse.json({ error: "Couldn't save the image. Try again." }, { status: 500 })
    const old = await getStaticQrConfig(merchantId)
    if (old) await supabaseAdmin.storage.from(STATIC_QR_BUCKET).remove([old.path]).catch(() => {})
    pathPatch = { path, mime }
  } else if (!(await getStaticQrConfig(merchantId))) {
    return NextResponse.json({ error: "Upload your QR image." }, { status: 400 })
  }

  const { error } = await saveConfig(merchantId, { ...fields, ...pathPatch })
  if (error) return NextResponse.json({ error: "Couldn't save." }, { status: 500 })
  await audit({ merchantId, actorId: user.id, action: "payment.static_qr_saved", details: { label: fields.label, replaced_image: !!pathPatch.path }, req })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: Request) {
  const a = await auth()
  if (a.res) return a.res
  const { merchantId, user } = a.session!
  const old = await getStaticQrConfig(merchantId)
  if (old) await supabaseAdmin.storage.from(STATIC_QR_BUCKET).remove([old.path]).catch(() => {})
  await saveConfig(merchantId, null)
  await audit({ merchantId, actorId: user.id, action: "payment.static_qr_removed", req })
  return NextResponse.json({ ok: true })
}
