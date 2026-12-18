import { NextResponse } from "next/server"
import React from "react"
import { Document, Page, Text, View, StyleSheet, renderToBuffer } from "@react-pdf/renderer"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"

export const runtime = "nodejs"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Torcia's own details as the seller. Set these in the environment before going live.
const SELLER = {
  name: process.env.TORCIA_LEGAL_NAME || "Torcia",
  address: process.env.TORCIA_ADDRESS || "",
  taxId: process.env.TORCIA_TAX_ID || "",
  email: process.env.TORCIA_BILLING_EMAIL || "billing@torcia.tech",
}

const s = StyleSheet.create({
  page: { padding: 48, fontFamily: "Helvetica", fontSize: 10, color: "#0f172a" },
  head: { flexDirection: "row", justifyContent: "space-between", marginBottom: 36 },
  brand: { fontSize: 22, fontFamily: "Helvetica-Bold" },
  muted: { color: "#64748b" },
  title: { fontSize: 16, fontFamily: "Helvetica-Bold", color: "#4f46e5", textAlign: "right" },
  block: { marginBottom: 24 },
  label: { fontSize: 8, color: "#94a3b8", textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 },
  th: { flexDirection: "row", backgroundColor: "#f1f5f9", paddingVertical: 8, paddingHorizontal: 10, fontFamily: "Helvetica-Bold" },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#e2e8f0", paddingVertical: 10, paddingHorizontal: 10 },
  c1: { width: "55%" }, c2: { width: "15%", textAlign: "right" }, c3: { width: "30%", textAlign: "right" },
  total: { flexDirection: "row", justifyContent: "space-between", alignSelf: "flex-end", width: "45%", marginTop: 14, paddingTop: 8, borderTopWidth: 2, borderTopColor: "#0f172a", fontFamily: "Helvetica-Bold", fontSize: 12 },
  paid: { marginTop: 28, alignSelf: "flex-start", paddingVertical: 4, paddingHorizontal: 10, borderRadius: 4, backgroundColor: "#ecfdf5", color: "#047857", fontFamily: "Helvetica-Bold" },
  foot: { position: "absolute", bottom: 40, left: 48, right: 48, textAlign: "center", fontSize: 8, color: "#94a3b8" },
})

const money = (n: number) => `NPR ${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kathmandu" })

function InvoiceDoc({ p, m, plan }: { p: any; m: any; plan: string }) {
  const paidAt = p.paid_at || p.created_at
  const from = new Date(paidAt)
  const to = new Date(from.getTime()); to.setMonth(to.getMonth() + Number(p.months || 1))
  return (
    <Document title={`Torcia invoice ${p.reference}`} author="Torcia">
      <Page size="A4" style={s.page}>
        <View style={s.head}>
          <View>
            <Text style={s.brand}>Torcia</Text>
            <Text style={s.muted}>{SELLER.name}</Text>
            {SELLER.address ? <Text style={s.muted}>{SELLER.address}</Text> : null}
            {SELLER.taxId ? <Text style={s.muted}>PAN/VAT: {SELLER.taxId}</Text> : null}
            <Text style={s.muted}>{SELLER.email}</Text>
          </View>
          <View>
            <Text style={s.title}>INVOICE</Text>
            <Text style={{ textAlign: "right", marginTop: 6 }}>No. TOR-{p.reference}</Text>
            <Text style={[s.muted, { textAlign: "right" }]}>Date: {day(paidAt)}</Text>
          </View>
        </View>

        <View style={s.block}>
          <Text style={s.label}>Billed to</Text>
          <Text style={{ fontFamily: "Helvetica-Bold" }}>{m.business_name || "Merchant"}</Text>
          {m.email ? <Text style={s.muted}>{m.email}</Text> : null}
          {m.phone ? <Text style={s.muted}>{m.phone}</Text> : null}
          {m.country ? <Text style={s.muted}>{m.country}</Text> : null}
        </View>

        <View style={s.th}><Text style={s.c1}>Description</Text><Text style={s.c2}>Months</Text><Text style={s.c3}>Amount</Text></View>
        <View style={s.tr}>
          <View style={s.c1}>
            <Text>Torcia {plan} plan subscription</Text>
            <Text style={[s.muted, { fontSize: 8, marginTop: 2 }]}>Service period {day(from.toISOString())} – {day(to.toISOString())}</Text>
          </View>
          <Text style={s.c2}>{p.months}</Text>
          <Text style={s.c3}>{money(p.amount_npr)}</Text>
        </View>
        <View style={s.total}><Text>Total paid</Text><Text>{money(p.amount_npr)}</Text></View>

        <Text style={s.paid}>PAID · ref {p.reference}</Text>
        <Text style={s.foot}>Thank you for using Torcia. Questions about this invoice? Write to us from Help & Support in your dashboard.</Text>
      </Page>
    </Document>
  )
}

/** PDF invoice for one of the store's paid Torcia plan payments. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const rl = await rateLimit("billing-invoice", session.user.id, 30, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const { data: p } = await supabaseAdmin.from("subscription_payments")
    .select("id, reference, amount_npr, months, status, created_at, paid_at, tier:subscription_tiers(display_name)")
    .eq("id", id).eq("merchant_id", session.merchantId).maybeSingle()
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (p.status !== "paid") return NextResponse.json({ error: "Invoices are available once the payment is confirmed." }, { status: 409 })
  const { data: m } = await supabaseAdmin.from("merchants").select("*").eq("id", session.merchantId).maybeSingle()
  const tier = Array.isArray((p as any).tier) ? (p as any).tier[0] : (p as any).tier

  const pdf = await renderToBuffer(<InvoiceDoc p={p} m={m || {}} plan={tier?.display_name || ""} />)
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="torcia-invoice-${String(p.reference).replace(/[^\w-]/g, "")}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  })
}
