import { supabaseAdmin } from "@/lib/supabase/admin"

export const AUDIENCES = ["all", "last_30_days", "past_buyers", "abandoned_cart"] as const
export type Audience = (typeof AUDIENCES)[number]

const PAID = ["paid", "processing", "shipped", "delivered"]
const OPTED_OUT = ["opted_out", "unsubscribed", "stop"]

/**
 * WhatsApp contacts a campaign may go to. Contacts tagged opted_out / unsubscribed / stop are
 * always excluded (WhatsApp marketing requires opt-in, and a "STOP" must be honoured).
 */
export async function resolveAudience(merchantId: string, audience: Audience) {
  const { data: contacts } = await supabaseAdmin
    .from("contacts")
    .select("id, name, phone, tags, last_seen_at")
    .eq("merchant_id", merchantId)
    .eq("platform", "whatsapp")
    .not("phone", "is", null)
    .limit(10000)
  let list = (contacts || []).filter((c) => {
    const tags: string[] = Array.isArray(c.tags) ? c.tags.map((t: string) => String(t).toLowerCase()) : []
    return c.phone && !tags.some((t) => OPTED_OUT.includes(t))
  })

  if (audience === "last_30_days") {
    const since = Date.now() - 30 * 24 * 60 * 60 * 1000
    list = list.filter((c) => c.last_seen_at && new Date(c.last_seen_at).getTime() >= since)
  } else if (audience === "past_buyers" || audience === "abandoned_cart") {
    const { data: orders } = await supabaseAdmin.from("orders").select("contact_id, customer_phone, status").eq("merchant_id", merchantId).limit(20000)
    const buyers = new Set<string>()
    const abandoned = new Set<string>()
    for (const o of orders || []) {
      const keys = [o.contact_id, o.customer_phone].filter(Boolean) as string[]
      for (const k of keys) (PAID.includes(o.status) ? buyers : ["expired", "pending_payment"].includes(o.status) ? abandoned : new Set()).add(k)
    }
    const has = (set: Set<string>, c: any) => set.has(c.id) || set.has(c.phone)
    list = audience === "past_buyers" ? list.filter((c) => has(buyers, c)) : list.filter((c) => has(abandoned, c) && !has(buyers, c))
  }
  // One message per phone number.
  const seen = new Set<string>()
  return list.filter((c) => (seen.has(c.phone) ? false : (seen.add(c.phone), true)))
}

/** Meta template names: lowercase letters, digits and underscores only. */
export function templateNameFor(campaignName: string, id: string) {
  const slug = campaignName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "campaign"
  return `torcia_${slug}_${id.replace(/-/g, "").slice(0, 8)}`
}

/** Meta wants numbered variables ({{1}}, {{2}}…) and an example value for each. */
export function templateVariables(body: string) {
  const nums = Array.from(new Set(Array.from(body.matchAll(/\{\{(\d+)\}\}/g)).map((m) => Number(m[1])))).sort((a, b) => a - b)
  return nums
}

export const firstName = (name?: string | null) => (String(name || "").trim().split(/\s+/)[0] || "there").slice(0, 40)
