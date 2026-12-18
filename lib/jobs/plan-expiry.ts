import { supabaseAdmin } from "@/lib/supabase/admin"
import { notifyMerchant } from "@/lib/notifications"
import { MIN_ONLINE_PAYMENT_NPR } from "@/lib/fees"

const DAY = 86_400_000

/**
 * Plan-expiry reminders (idempotent; safe to run every hour):
 *  - 7, 3 and 1 day(s) before a paid plan ends: in-app + email reminder (once per bucket),
 *  - when it has ended: mark the subscription expired (limits already fall back to Starter in
 *    consume_usage) and send one "plan ended" notice.
 */
export async function runPlanExpiryJob() {
  const now = Date.now()
  const { data: rows, error } = await supabaseAdmin
    .from("merchants")
    .select("id, business_name, current_period_end, subscription_status, tier:subscription_tiers(name, display_name, price_npr)")
    .not("current_period_end", "is", null)
    .lte("current_period_end", new Date(now + 7 * DAY + 3_600_000).toISOString())
    .limit(5000)
  if (error) throw new Error(error.message)

  let reminders = 0, expired = 0
  for (const m of rows || []) {
    const tier = (Array.isArray((m as any).tier) ? (m as any).tier[0] : (m as any).tier) as { name: string; display_name: string; price_npr: number } | null
    if (!tier || Number(tier.price_npr) <= 0) continue
    const end = new Date(m.current_period_end as string).getTime()
    const endDay = new Date(end).toISOString().slice(0, 10)
    const endLabel = new Date(end).toLocaleDateString("en-US", { timeZone: "Asia/Kathmandu", dateStyle: "long" })

    if (end <= now) {
      if (m.subscription_status !== "expired") {
        await supabaseAdmin.from("merchants").update({ subscription_status: "expired" }).eq("id", m.id).neq("subscription_status", "expired")
      }
      const sent = await notifyMerchant({
        merchantId: m.id, kind: "plan_expired", severity: "critical", email: true, link: "/dashboard/billing",
        dedupeKey: `plan-expired:${endDay}`,
        title: `Your ${tier.display_name} plan has ended`,
        body: `Your plan ended on ${endLabel}. Your store is now on the Free plan (its limits and 2.5% payment fee), so Torcia AI may stop replying once those limits are reached. Renew in Billing to restore your ${tier.display_name} features.`,
      })
      if (sent) expired++
      continue
    }

    const daysLeft = Math.ceil((end - now) / DAY)
    const bucket = daysLeft <= 1 ? 1 : daysLeft <= 3 ? 3 : daysLeft <= 7 ? 7 : null
    if (!bucket) continue
    const sent = await notifyMerchant({
      merchantId: m.id, kind: "plan_expiring", severity: bucket === 1 ? "critical" : "warning", email: true, link: "/dashboard/billing",
      dedupeKey: `plan-expiry:${endDay}:${bucket}`,
      title: bucket === 1 ? `Your ${tier.display_name} plan ends tomorrow` : `Your ${tier.display_name} plan ends in ${bucket} days`,
      body: `Your plan renews by payment and ends on ${endLabel}. Renew now with Khalti in Billing so Torcia AI keeps replying without interruption.`,
    })
    if (sent) reminders++
  }
  const feeNotices = await sendFeeDueNotices()
  return { checked: rows?.length || 0, reminders, expired, feeNotices }
}

/**
 * Once a month (from the 1st, Nepal time): tell each store what it owes in payment fees for the
 * months that have ended. Balances under the Khalti minimum roll over. Safe to run every hour.
 */
async function sendFeeDueNotices() {
  const now = new Date()
  const ktm = new Date(now.getTime() + 345 * 60_000) // UTC+5:45
  const month = ktm.toISOString().slice(0, 7)
  // Start of this month in Nepal time, as UTC.
  const monthStart = new Date(Date.UTC(ktm.getUTCFullYear(), ktm.getUTCMonth(), 1) - 345 * 60_000).toISOString()
  const { data, error } = await supabaseAdmin.from("platform_fees").select("merchant_id, fee_npr")
    .is("payment_id", null).lt("charged_at", monthStart).limit(50000)
  if (error) return 0 // table not there yet (fees migration not applied)

  const due = new Map<string, number>()
  for (const r of data || []) due.set(r.merchant_id, (due.get(r.merchant_id) || 0) + Number(r.fee_npr || 0))
  let sent = 0
  for (const [merchantId, total] of due) {
    if (total < MIN_ONLINE_PAYMENT_NPR) continue
    const amount = `Rs. ${total.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
    const ok = await notifyMerchant({
      merchantId, kind: "billing", severity: "warning", email: true, link: "/dashboard/billing",
      dedupeKey: `fees-due:${month}`,
      title: `Payment fees due: ${amount}`,
      body: `Your dynamic QR payment fees for last month come to ${amount}. Pay them with Khalti in Billing; they're also added automatically when you renew or change your plan.`,
    })
    if (ok) sent++
  }
  return sent
}
