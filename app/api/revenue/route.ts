import { NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { storeLocale } from "@/lib/locale"

const DAY = 86_400_000
const PAID = ["paid", "processing", "shipped", "delivered", "confirmed"]
const RANGES: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90, "365d": 365 }


/**
 * Sales report for the signed-in store: orders (product sellers) and paid invoices (service
 * businesses), compared with the previous period of the same length. Owners/admins only.
 */
export async function GET(req: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role === "order_manager") return NextResponse.json({ error: "Only admins can view revenue." }, { status: 403 })
  const rl = await rateLimit("revenue", session.user.id, 60, 60)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const days = RANGES[new URL(req.url).searchParams.get("range") || "30d"] || 30
  // Days are bucketed in the store's own timezone.
  const { data: store } = await supabaseAdmin.from("merchants").select("*").eq("id", session.merchantId).maybeSingle()
  const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: storeLocale(store).timezone })
  const storeDay = (d: string | number | Date) => dayFmt.format(new Date(d))
  const now = Date.now()
  const start = new Date(now - days * DAY)
  const prevStart = new Date(now - 2 * days * DAY)

  const [orders, invoices] = await Promise.all([
    supabaseAdmin.from("orders").select("id, status, amount, items, platform, payment_method, customer_phone, contact_id, created_at")
      .eq("merchant_id", session.merchantId).gte("created_at", prevStart.toISOString()).limit(50000),
    supabaseAdmin.from("invoices").select("total, status, paid_at, created_at")
      .eq("merchant_id", session.merchantId).gte("created_at", prevStart.toISOString()).limit(20000),
  ])
  if (orders.error) return NextResponse.json({ error: "Couldn't load sales." }, { status: 500 })

  const cur = (orders.data || []).filter((o) => new Date(o.created_at) >= start)
  const prev = (orders.data || []).filter((o) => new Date(o.created_at) < start)
  const paidCur = cur.filter((o) => PAID.includes(o.status))
  const paidPrev = prev.filter((o) => PAID.includes(o.status))
  const sum = (rows: any[], k = "amount") => rows.reduce((s, r) => s + Number(r[k] || 0), 0)

  const invCur = (invoices.data || []).filter((i) => i.status === "paid" && new Date(i.paid_at || i.created_at) >= start)
  const invPrev = (invoices.data || []).filter((i) => i.status === "paid" && new Date(i.paid_at || i.created_at) < start)

  const gross = sum(paidCur) + sum(invCur, "total")
  const grossPrev = sum(paidPrev) + sum(invPrev, "total")
  const ordersCount = paidCur.length
  const change = (a: number, b: number) => (b === 0 ? (a > 0 ? 100 : 0) : Math.round(((a - b) / b) * 1000) / 10)

  // Daily series (Nepal time), every day present so the chart has no gaps.
  const series: Record<string, { date: string; sales: number; orders: number }> = {}
  for (let i = days - 1; i >= 0; i--) { const d = storeDay(now - i * DAY); series[d] = { date: d, sales: 0, orders: 0 } }
  for (const o of paidCur) { const d = storeDay(o.created_at); if (series[d]) { series[d].sales += Number(o.amount || 0); series[d].orders++ } }
  for (const i of invCur) { const d = storeDay(i.paid_at || i.created_at); if (series[d]) series[d].sales += Number(i.total || 0) }

  // Top products from order line items.
  const products: Record<string, { name: string; qty: number; revenue: number }> = {}
  for (const o of paidCur) {
    const items: any[] = Array.isArray(o.items) ? o.items : []
    for (const it of items) {
      const name = String(it.name || "Item").slice(0, 80)
      const qty = Number(it.quantity || 1)
      products[name] ||= { name, qty: 0, revenue: 0 }
      products[name].qty += qty
      products[name].revenue += Number(it.price || 0) * qty
    }
  }

  const group = (key: "platform" | "payment_method") => {
    const g: Record<string, { key: string; sales: number; orders: number }> = {}
    for (const o of paidCur) { const k = String(o[key] || "other"); g[k] ||= { key: k, sales: 0, orders: 0 }; g[k].sales += Number(o.amount || 0); g[k].orders++ }
    return Object.values(g).sort((a, b) => b.sales - a.sales)
  }

  // Repeat customers: bought more than once in the period.
  const perCustomer: Record<string, number> = {}
  for (const o of paidCur) { const k = o.contact_id || o.customer_phone; if (k) perCustomer[k] = (perCustomer[k] || 0) + 1 }
  const customers = Object.keys(perCustomer).length
  const repeat = Object.values(perCustomer).filter((n) => n > 1).length

  return NextResponse.json({
    range: days,
    totals: {
      gross, grossChange: change(gross, grossPrev),
      orders: ordersCount, ordersChange: change(ordersCount, paidPrev.length),
      aov: ordersCount ? Math.round(sum(paidCur) / ordersCount) : 0,
      invoiceRevenue: sum(invCur, "total"), invoicesPaid: invCur.length,
      pending: sum(cur.filter((o) => o.status === "pending_payment")),
      refunded: sum(cur.filter((o) => o.status === "refunded")),
      cancelled: cur.filter((o) => o.status === "cancelled" || o.status === "expired").length,
      conversion: cur.length ? Math.round((paidCur.length / cur.length) * 1000) / 10 : 0,
      customers, repeatRate: customers ? Math.round((repeat / customers) * 1000) / 10 : 0,
    },
    series: Object.values(series),
    topProducts: Object.values(products).sort((a, b) => b.revenue - a.revenue).slice(0, 8),
    byChannel: group("platform"),
    byPayment: group("payment_method"),
  }, { headers: { "Cache-Control": "private, no-store" } })
}
