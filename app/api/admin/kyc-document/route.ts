import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin/auth"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { audit } from "@/lib/security/audit"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Short-lived (60s) link to one KYC document. Every view is audit-logged. */
export async function GET(req: Request) {
  const g = await requireAdmin("kyc.documents")
  if (!g.ok) return g.res
  const url = new URL(req.url)
  const merchantId = url.searchParams.get("merchant") || ""
  const path = url.searchParams.get("path") || ""
  if (!UUID.test(merchantId) || !path.startsWith(`${merchantId}/`) || path.includes("..")) return NextResponse.json({ error: "Invalid document" }, { status: 400 })

  const { data: kyc } = await supabaseAdmin.from("merchant_kyc").select("documents").eq("merchant_id", merchantId).maybeSingle()
  const doc = (Array.isArray(kyc?.documents) ? kyc!.documents : []).find((d: any) => d?.path === path)
  if (!doc) return NextResponse.json({ error: "Document not found" }, { status: 404 })

  const { data, error } = await supabaseAdmin.storage.from("kyc-documents").createSignedUrl(path, 60)
  if (error || !data) return NextResponse.json({ error: "Couldn't open the document." }, { status: 500 })
  await audit({ merchantId, actorId: g.admin.id, actorType: "admin", action: "admin.kyc_document_viewed", details: { admin: g.admin.email, type: (doc as any).type }, req })
  return NextResponse.json({ url: data.signedUrl, type: (doc as any).type, name: (doc as any).name })
}
