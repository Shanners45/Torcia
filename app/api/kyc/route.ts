import { NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { audit } from "@/lib/security/audit"
import { encrypt } from "@/lib/crypto"
import { notifyAdmins } from "@/lib/notifications"

export const runtime = "nodejs"

const DOC_TYPES = ["registration_certificate", "pan_vat_certificate", "owner_id_front", "owner_id_back", "other"] as const
const REQUIRED_DOCS = ["registration_certificate", "pan_vat_certificate", "owner_id_front"]

const Doc = z.object({ type: z.enum(DOC_TYPES), path: z.string().max(200), name: z.string().trim().max(120) })
const Body = z.object({
  submit: z.boolean().default(false),
  legal_name: z.string().trim().min(2, "Enter the registered business name").max(160),
  business_type: z.enum(["sole_proprietorship", "partnership", "private_limited", "public_limited", "ngo", "other"]),
  registration_number: z.string().trim().min(2, "Enter the registration number").max(60),
  pan_vat_number: z.string().trim().regex(/^\d{9}$/, "PAN/VAT number must be 9 digits"),
  registered_address: z.string().trim().min(5, "Enter the registered address").max(300),
  owner_full_name: z.string().trim().min(3, "Enter the owner's full name").max(120),
  owner_phone: z.string().trim().regex(/^(\+?977)?9[6-8]\d{8}$/, "Enter a valid Nepali mobile number"),
  owner_id_type: z.enum(["citizenship", "passport", "national_id", "driving_license"]),
  owner_id_number: z.string().trim().max(40).optional(),
  documents: z.array(Doc).max(8),
})

async function session() {
  const s = await getMerchantSession()
  if (!s) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) }
  if (s.role !== "owner" && s.role !== "admin") return { error: NextResponse.json({ error: "Only the store owner or an admin can manage verification." }, { status: 403 }) }
  return { s }
}

/** The store's own KYC (never the encrypted ID number). */
export async function GET() {
  const { s, error } = await session()
  if (error) return error
  const { data } = await supabaseAdmin.from("merchant_kyc")
    .select("status, legal_name, business_type, registration_number, pan_vat_number, registered_address, owner_full_name, owner_phone, owner_id_type, owner_id_last4, documents, submitted_at, reviewed_at, rejection_reason")
    .eq("merchant_id", s!.merchantId).maybeSingle()
  return NextResponse.json({ kyc: data, merchantId: s!.merchantId })
}

/** Save a draft or submit for review. Locked while under review or once approved. */
export async function POST(req: Request) {
  const { s, error } = await session()
  if (error) return error
  const rl = await rateLimit("kyc-save", s!.user.id, 20, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const p = Body.safeParse(await req.json().catch(() => null))
  if (!p.success) return NextResponse.json({ error: Object.values(p.error.flatten().fieldErrors).flat()[0] || "Check the form." }, { status: 400 })
  const b = p.data
  const merchantId = s!.merchantId

  const { data: existing } = await supabaseAdmin.from("merchant_kyc").select("status, owner_id_number_enc, owner_id_last4").eq("merchant_id", merchantId).maybeSingle()
  if (existing?.status === "pending") return NextResponse.json({ error: "Your verification is under review. You can edit it if Torcia asks for changes." }, { status: 409 })
  if (existing?.status === "approved") return NextResponse.json({ error: "Your business is already verified. Contact support to change verified details." }, { status: 409 })

  // Every document must be inside this store's private folder and actually uploaded.
  for (const d of b.documents) {
    if (!d.path.startsWith(`${merchantId}/`) || d.path.includes("..")) return NextResponse.json({ error: "Invalid document." }, { status: 400 })
  }
  if (b.documents.length) {
    const { data: files } = await supabaseAdmin.storage.from("kyc-documents").list(merchantId, { limit: 100 })
    const present = new Set((files || []).map((f) => `${merchantId}/${f.name}`))
    if (b.documents.some((d) => !present.has(d.path))) return NextResponse.json({ error: "A document didn't finish uploading. Upload it again." }, { status: 400 })
  }

  const idNumber = (b.owner_id_number || "").replace(/\s+/g, "")
  const idEnc = idNumber ? encrypt(idNumber) : existing?.owner_id_number_enc || null
  const idLast4 = idNumber ? idNumber.slice(-4) : existing?.owner_id_last4 || null

  if (b.submit) {
    const have = new Set(b.documents.map((d) => d.type))
    const missing = REQUIRED_DOCS.filter((t) => !have.has(t as any))
    if (missing.length) return NextResponse.json({ error: `Upload: ${missing.map((m) => m.replace(/_/g, " ")).join(", ")}.` }, { status: 400 })
    if (!idEnc) return NextResponse.json({ error: "Enter the owner's ID number." }, { status: 400 })
  }

  const now = new Date().toISOString()
  const row = {
    merchant_id: merchantId,
    status: b.submit ? "pending" : (existing?.status === "rejected" || existing?.status === "resubmit" ? existing.status : "draft"),
    legal_name: b.legal_name, business_type: b.business_type, registration_number: b.registration_number,
    pan_vat_number: b.pan_vat_number, registered_address: b.registered_address, owner_full_name: b.owner_full_name,
    owner_phone: b.owner_phone, owner_id_type: b.owner_id_type, owner_id_number_enc: idEnc, owner_id_last4: idLast4,
    documents: b.documents.map((d) => ({ ...d, uploaded_at: now })), updated_at: now,
    ...(b.submit ? { submitted_at: now, rejection_reason: null } : {}),
  }
  const { error: dbErr } = await supabaseAdmin.from("merchant_kyc").upsert(row, { onConflict: "merchant_id" })
  if (dbErr) {
    console.error("[KYC] save failed:", dbErr.message)
    return NextResponse.json({ error: "Couldn't save. Please try again." }, { status: 500 })
  }

  if (b.submit) {
    await supabaseAdmin.from("merchants").update({ kyc_status: "pending" }).eq("id", merchantId)
    await audit({ merchantId, actorId: s!.user.id, action: "kyc.submitted", details: { legal_name: b.legal_name, documents: b.documents.length }, req })
    await notifyAdmins(`New KYC submission: ${b.legal_name}`, `A merchant submitted business verification and is waiting for review.`, `/admin/merchants/${merchantId}`)
  }
  return NextResponse.json({ ok: true, status: row.status })
}
