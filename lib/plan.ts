import { supabaseAdmin } from "@/lib/supabase/admin"

export type Tier = {
  id: string
  name: string
  display_name: string
  price_npr: number
  max_products: number
  max_channels: number
  max_team_members: number
  max_ai_replies: number
  max_auto_orders: number
  vision_ai_enabled: boolean
}

/**
 * The plan limits that apply to a merchant right now. A paid plan whose period has ended falls
 * back to Starter limits (same rule as the consume_usage database function). -1 means unlimited.
 */
export async function getEffectiveTier(merchantId: string): Promise<Tier | null> {
  const { data: m } = await supabaseAdmin
    .from("merchants")
    .select("subscription_tier_id, current_period_end")
    .eq("id", merchantId)
    .maybeSingle()
  if (!m) return null
  const lapsed = m.current_period_end && new Date(m.current_period_end).getTime() < Date.now()
  const q = supabaseAdmin.from("subscription_tiers").select("*")
  const { data } = lapsed || !m.subscription_tier_id
    ? await q.eq("name", "starter").maybeSingle()
    : await q.eq("id", m.subscription_tier_id).maybeSingle()
  if (data) return data as Tier
  const { data: starter } = await supabaseAdmin.from("subscription_tiers").select("*").eq("name", "starter").maybeSingle()
  return (starter as Tier) || null
}

export const withinLimit = (used: number, limit: number | null | undefined) =>
  limit === -1 || limit === null || limit === undefined || used < limit
