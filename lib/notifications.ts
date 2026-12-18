import { supabaseAdmin } from "@/lib/supabase/admin"
import { sendEmail } from "@/lib/email"

export type NotifySeverity = "info" | "success" | "warning" | "critical"

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!))

export function noticeEmailHtml(n: { businessName?: string | null; title: string; body?: string | null; link?: string | null; severity: NotifySeverity }) {
  const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"
  const color = { info: "#6366F1", success: "#10B981", warning: "#F59E0B", critical: "#E11D48" }[n.severity]
  const href = n.link ? (n.link.startsWith("http") ? n.link : `${site}${n.link}`) : `${site}/dashboard`
  return `<div style="background:#f8fafc;padding:32px 16px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
    <div style="height:4px;background:${color}"></div>
    <div style="padding:28px 32px">
      <div style="font-size:18px;font-weight:800;color:#6366F1;margin-bottom:18px">Torcia</div>
      ${n.businessName ? `<p style="font-size:14px;color:#475569;margin:0 0 6px">Hi ${esc(n.businessName)},</p>` : ""}
      <p style="font-size:17px;font-weight:700;color:#0f172a;margin:0 0 10px">${esc(n.title)}</p>
      ${n.body ? `<p style="font-size:14px;color:#475569;line-height:1.6;margin:0 0 22px;white-space:pre-line">${esc(n.body)}</p>` : ""}
      <a href="${esc(href)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:700;font-size:14px">Open dashboard</a>
      <p style="font-size:12px;color:#94a3b8;margin:24px 0 0">You're receiving this because you run a store on Torcia.</p>
    </div>
  </div></div>`
}

/**
 * In-app notification (shows in the merchant's bell) plus optional email. `dedupeKey` makes it
 * idempotent: the same reminder is never stored or emailed twice.
 * Returns true when a new notification was created.
 */
export async function notifyMerchant(input: {
  merchantId: string
  kind: string
  title: string
  body?: string
  link?: string
  severity?: NotifySeverity
  dedupeKey?: string
  email?: boolean
  createdBy?: string | null
}): Promise<boolean> {
  const severity = input.severity || "info"
  const { data, error } = await supabaseAdmin.from("merchant_notifications").insert({
    merchant_id: input.merchantId, kind: input.kind, title: input.title.slice(0, 160), body: input.body?.slice(0, 2000) || null,
    link: input.link || null, severity, dedupe_key: input.dedupeKey || null, created_by: input.createdBy ?? null,
  }).select("id").maybeSingle()
  if (error) {
    if (error.code === "23505") return false // already sent (dedupe)
    console.error("[NOTIFY] insert failed:", error.message)
    return false
  }
  if (input.email && data) {
    const { data: m } = await supabaseAdmin.from("merchants").select("email, business_name").eq("id", input.merchantId).maybeSingle()
    if (m?.email) {
      const sent = await sendEmail({ to: m.email, subject: input.title, html: noticeEmailHtml({ businessName: m.business_name, title: input.title, body: input.body, link: input.link, severity }) }).catch(() => ({ ok: false }))
      if ("ok" in sent && sent.ok) await supabaseAdmin.from("merchant_notifications").update({ emailed: true }).eq("id", data.id)
    }
  }
  return !!data
}

/** Emails every active admin (e.g. a new KYC submission). Never throws. */
export async function notifyAdmins(subject: string, body: string, link?: string) {
  try {
    const { data: admins } = await supabaseAdmin.from("platform_admins").select("email").eq("status", "active").in("role", ["super_admin", "admin"])
    await Promise.all((admins || []).map((a) => sendEmail({ to: a.email, subject, html: noticeEmailHtml({ title: subject, body, link, severity: "info" }) }).catch(() => null)))
  } catch (e: any) {
    console.error("[NOTIFY] admin email failed:", e?.message)
  }
}
