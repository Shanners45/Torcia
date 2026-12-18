import { NextResponse } from "next/server"
import OpenAI from "openai"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getMerchantSession } from "@/lib/supabase/require-merchant"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { getEffectiveTier } from "@/lib/plan"
import { feePct, formatPct, MIN_ONLINE_PAYMENT_NPR } from "@/lib/fees"

/**
 * Torcia AI for merchants: answers "how do I…" questions about the dashboard, using the store's own
 * plan, usage and setup. It never sees customer chats, and it does not count against the plan's AI replies.
 */

const Body = z.object({
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().trim().min(1).max(2000),
  })).min(1).max(20),
  path: z.string().max(120).optional(),
})

const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Admin", sub_admin: "Sub-admin", order_manager: "Order manager" }
const limit = (n: number | null | undefined) => (n === -1 ? "unlimited" : n == null ? "not set" : n.toLocaleString())

const GUIDE = `
WHAT TORCIA IS
Torcia is an AI inbox for online stores. Customer messages from WhatsApp, Facebook Messenger, Instagram and email land in one Inbox. Torcia AI answers customers, takes orders and sends a payment QR. The team can take over any chat.

DASHBOARD PAGES (link them exactly like this)
- [Overview](/dashboard): today's chats, orders and revenue at a glance.
- [Inbox](/dashboard/inbox): every customer chat. Reply yourself, hand a chat to a teammate, or let Torcia AI answer. Raise a ticket from a chat.
- [Orders](/dashboard/orders): track payment, packing, shipping and delivery. Customers are messaged automatically at each step. Filter by date, payment method and status; export to CSV.
- [Invoices](/dashboard/invoices): for service businesses (consultancy, hospitality) instead of Orders.
- [Revenue](/dashboard/revenue): paid orders/invoices only. Unpaid QRs and cancelled orders are not counted.
- [Tickets](/dashboard/tickets): customer issues raised from the Inbox (complaints, returns, problems), with priority and status.
- [Customers](/dashboard/contacts): everyone who messaged the store, added automatically. Search, filter by channel, tag, export CSV.
- [Products](/dashboard/products): the catalogue Torcia AI sells from. Each product has a tag, a price, optional variants and special prices, and availability. Plan limits the number of products.
- [Gift codes](/dashboard/gift-codes): for digital products. Upload codes; Torcia AI sends one automatically after the payment is confirmed. Codes are stored encrypted.
- [Broadcasts](/dashboard/broadcast): WhatsApp campaigns (admins only). Write the message, submit it to Meta for approval, then send. WhatsApp must be connected. Customers tagged opted_out are always skipped.
- [Automations](/dashboard/automations): what Torcia does on its own and when it hands customers to the team.
- [Torcia AI](/dashboard/ai-settings): store details, policies, delivery info and FAQs the AI uses when answering customers. Better details give better answers.
- [Channels](/dashboard/channels): connect WhatsApp, Messenger, Instagram and email. The plan limits how many channels can be connected.
- [Payments](/dashboard/payment-setup): how customers pay. Upload your own payment QR and it works right away (you confirm payments yourself). Verified businesses can switch on automatic QR (Fonepay/NepalPay, stores in Nepal only) where the bank confirms the payment and the order moves on by itself.
- [Team access](/dashboard/team): add staff with their own login. Roles: Admin (everything except billing ownership; manages sub-admins and order managers), Sub-admin (inbox, orders, customers, products, payments), Order manager (orders only).
- [Billing & usage](/dashboard/billing): plan, monthly usage, payment fees, receipts, compare plans.
- [Account settings](/dashboard/settings): business details, country/currency/timezone, [Verification](/dashboard/settings?tab=verification), password and "sign out of all devices".
- [Help & support](/dashboard/support): message the Torcia team; replies arrive there.

BILLING RULES
- Plans are paid with Khalti from Billing & usage. There is no auto-debit: renew from Billing before the period ends.
- When a paid plan ends, the store falls back to the free plan's limits until it is renewed. Nothing is deleted.
- AI replies and auto orders reset on the 1st of each month.
- Automatic (bank-confirmed) QR payments carry a small fee per paid order, set by the plan. Fees add up during the month and are paid from Billing & usage. Your own static QR has no Torcia fee.
- Online QR payments must be at least Rs ${MIN_ONLINE_PAYMENT_NPR}.

VERIFICATION
Verification (KYC) is only needed for automatic QR payments. Everything else works without it. Submit it from Account settings → Verification; Torcia reviews it. Until approved, Torcia AI sends the store's own QR.
`.trim()

export async function POST(req: Request) {
  const session = await getMerchantSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const rl = await rateLimit("assistant", session.user.id, 30, 600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Message is empty or too long." }, { status: 400 })
  const { messages, path } = parsed.data
  if (messages[messages.length - 1].role !== "user") return NextResponse.json({ error: "Ask a question first." }, { status: 400 })

  const apiKey = process.env.NVIDIA_API_KEY || process.env.NVIDIA_VISION_API_KEY
  if (!apiKey) return NextResponse.json({ error: "Torcia AI help isn't switched on yet. Use Help & support to reach the team." }, { status: 503 })

  const id = session.merchantId
  const [{ data: m }, tier, { data: tiers }, { data: channels }, { count: products }] = await Promise.all([
    supabaseAdmin.from("merchants").select("*").eq("id", id).maybeSingle(),
    getEffectiveTier(id),
    supabaseAdmin.from("subscription_tiers").select("name, display_name, price_npr, max_products, max_channels, max_team_members, max_ai_replies, max_auto_orders, transaction_fee_pct").order("price_npr"),
    supabaseAdmin.from("integrations").select("platform, is_active").eq("merchant_id", id),
    supabaseAdmin.from("products").select("id", { count: "exact", head: true }).eq("merchant_id", id),
  ])
  if (!m) return NextResponse.json({ error: "Store not found." }, { status: 404 })

  const connected = (channels || []).filter((c) => c.is_active !== false).map((c) => c.platform)
  const periodEnd = m.current_period_end ? new Date(m.current_period_end) : null
  const lapsed = !!periodEnd && periodEnd.getTime() < Date.now()

  const store = [
    `Store: ${m.business_name || "unnamed"} (${m.store_category || "other"}), ${m.country || "Nepal"}, currency ${m.currency || "NPR"}.`,
    `Person asking: ${ROLE_LABEL[session.role] || session.role}. They are on the page ${path || "/dashboard"}.`,
    `Plan: ${tier?.display_name || "Free"}${periodEnd ? `, ${lapsed ? "ended" : "renews/ends"} ${periodEnd.toDateString()}` : ""}.`,
    `This month: ${m.ai_replies_used ?? 0} of ${limit(tier?.max_ai_replies)} AI replies, ${m.auto_orders_used ?? 0} of ${limit(tier?.max_auto_orders)} auto orders.`,
    `Products: ${products ?? 0} of ${limit(tier?.max_products)}. Channels connected: ${connected.length ? connected.join(", ") : "none"} (plan allows ${limit(tier?.max_channels)}). Team seats: ${limit(tier?.max_team_members)}.`,
    `Automatic QR fee on this plan: ${formatPct(feePct(tier as any))}. Verification status: ${m.kyc_status || "not started"}.${m.suspended_at ? " The store is SUSPENDED; only Torcia support can lift it." : ""}`,
  ].join("\n")

  const plans = (tiers || []).map((t) =>
    `- ${t.display_name}: Rs ${Number(t.price_npr || 0).toLocaleString()}/month, ${limit(t.max_ai_replies)} AI replies, ${limit(t.max_auto_orders)} auto orders, ${limit(t.max_products)} products, ${limit(t.max_channels)} channels, ${limit(t.max_team_members)} team members, automatic QR fee ${formatPct(feePct(t as any))}.`,
  ).join("\n")

  const system = `You are Torcia AI in help mode, the assistant inside the Torcia merchant dashboard. You help the merchant use Torcia: setup, features, billing, payments, channels and troubleshooting.

Rules:
- Answer in the language the merchant writes in. Be short and practical: 1–3 sentences or a few numbered steps. No headings, no tables.
- Point to the right page with a markdown link from the list below, e.g. [Payments](/dashboard/payment-setup). Use only those links.
- Use the store facts below for questions about their plan, limits, usage or setup. Do not invent features, prices or limits that are not written here.
- You cannot see customer chats, orders or payments and you cannot change settings. Say what to click instead.
- If you don't know, if something looks broken, if they ask about refunds, money they were charged, account suspension or anything only staff can do, say a person from the Torcia team should look at it and end your reply with the exact token [HANDOFF].
- Never ask for passwords, OTPs, card numbers or API keys.

${GUIDE}

PLANS
${plans || "- Plan list unavailable. Point to Billing & usage."}

THIS STORE
${store}`

  const model = process.env.HELP_AI_MODEL || process.env.AI_MODEL || "openai/gpt-oss-120b"
  try {
    const ai = new OpenAI({ baseURL: process.env.NVIDIA_API_BASE_URL || "https://integrate.api.nvidia.com/v1", apiKey, timeout: 45_000, maxRetries: 1 })
    const res = await ai.chat.completions.create({
      model,
      messages: [{ role: "system", content: system }, ...messages.slice(-12)],
      temperature: 0.3,
      max_tokens: 700,
    })
    let reply = (res.choices?.[0]?.message?.content || "").trim()
    const handoff = reply.includes("[HANDOFF]")
    reply = reply.replace(/\[HANDOFF\]/g, "").trim()
    if (!reply) reply = "I couldn't come up with an answer. The Torcia team can help you from Help & support."
    return NextResponse.json({ reply, handoff: handoff || reply.length === 0 })
  } catch (e) {
    const status = (e as { status?: number })?.status
    // 401/403: the NVIDIA key is wrong or expired. 404/410: the model was renamed or retired (set HELP_AI_MODEL / AI_MODEL).
    console.error(`[assistant] model=${model} status=${status ?? "-"}`, (e as Error)?.message)
    return NextResponse.json({ error: "Torcia AI is busy right now. Try again in a moment." }, { status: 502 })
  }
}
