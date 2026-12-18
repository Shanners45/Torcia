import { supabaseAdmin } from "@/lib/supabase/admin"
import { clientIp } from "./rate-limit"

/**
 * Records a sensitive action. Never throws: auditing must not break the action itself.
 * Requires the audit_logs table (supabase/migrations/20261128_security_orders_billing.sql).
 */
export async function audit(input: {
  merchantId: string | null
  actorId?: string | null
  actorType?: "user" | "system" | "ai" | "webhook" | "admin"
  action: string
  details?: Record<string, unknown>
  req?: Request
}) {
  try {
    await supabaseAdmin.from("audit_logs").insert({
      merchant_id: input.merchantId,
      actor_id: input.actorId ?? null,
      actor_type: input.actorType ?? "user",
      action: input.action,
      details: input.details ?? {},
      ip: input.req ? clientIp(input.req) : null,
      user_agent: input.req?.headers.get("user-agent")?.slice(0, 300) ?? null,
    })
  } catch (e: any) {
    console.error("[AUDIT] failed to record", input.action, e?.message)
  }
}
