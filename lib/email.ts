// Transactional email via Resend's HTTP API (no SDK needed). Disabled when RESEND_API_KEY is unset.

const escape = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!))

export async function sendEmail(input: { to: string; subject: string; html: string; replyTo?: string }) {
  const key = process.env.RESEND_API_KEY
  if (!key) {
    console.warn("[EMAIL] RESEND_API_KEY not set; skipping:", input.subject)
    return { skipped: true }
  }
  const from = process.env.EMAIL_FROM || "Torcia <noreply@torcia.tech>"
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [input.to], subject: input.subject, html: input.html, ...(input.replyTo ? { reply_to: input.replyTo } : {}) }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) {
    const err = await res.text().catch(() => "")
    console.error("[EMAIL] Resend error", res.status, err.slice(0, 200))
    return { ok: false }
  }
  return { ok: true }
}

export function receiptEmailHtml(r: {
  businessName?: string | null; planName: string; amount: number; months: number; reference: string; bankTxn?: string; renewsOn?: string | null
  paidWith?: string; fees?: number
}) {
  const row = (k: string, v: string) =>
    `<tr><td style="padding:10px 16px;color:#64748b;font-size:14px;border-bottom:1px solid #f1f5f9;width:40%">${k}</td><td style="padding:10px 16px;color:#0f172a;font-size:14px;border-bottom:1px solid #f1f5f9">${v}</td></tr>`
  const renews = r.renewsOn ? new Date(r.renewsOn).toLocaleDateString("en-US", { timeZone: "Asia/Kathmandu", dateStyle: "long" }) : "—"
  return `<div style="background:#f8fafc;padding:32px 16px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
    <div style="background:#6366F1;padding:28px 32px;color:#fff"><div style="font-size:20px;font-weight:800">Torcia</div>
      <div style="opacity:.85;font-size:13px;margin-top:4px">Payment receipt</div></div>
    <div style="padding:28px 32px">
      <p style="font-size:16px;color:#0f172a;margin:0 0 8px">Thank you${r.businessName ? `, ${escape(r.businessName)}` : ""}!</p>
      <p style="font-size:14px;color:#475569;line-height:1.6;margin:0 0 20px">${r.months > 0 ? `Your <strong>${escape(r.planName)}</strong> plan is active.` : "We've received your payment."} Here are your payment details.</p>
      <table style="width:100%;border-collapse:collapse;border:1px solid #f1f5f9;border-radius:12px">
        ${r.months > 0 ? row("Plan", `${escape(r.planName)} · ${r.months} month${r.months > 1 ? "s" : ""}`) : row("For", escape(r.planName))}
        ${r.fees ? row("Payment fees included", `Rs. ${Number(r.fees).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`) : ""}
        ${row("Amount paid", `Rs. ${Number(r.amount).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`)}
        ${row("Paid with", escape(r.paidWith || "Fonepay"))}
        ${row("Reference", escape(r.reference))}
        ${r.bankTxn ? row("Bank transaction", escape(r.bankTxn)) : ""}
        ${row("Active until", renews)}
      </table>
      <p style="font-size:12px;color:#94a3b8;margin:24px 0 0">Questions about this payment? Reply to this email.</p>
    </div>
  </div></div>`
}
