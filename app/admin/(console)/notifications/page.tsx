"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import { Loader2, Send } from "lucide-react"
import { adminFetch, Bone, dateFmt, Dialog, inputCls, Panel, Pill } from "@/components/admin/ui"
import { useAdmin } from "@/components/admin/admin-shell"
import { can } from "@/lib/admin/permissions"
import { cn } from "@/lib/utils"

const SEGMENTS = [
  { key: "all", label: "All active merchants" },
  { key: "kyc_not_submitted", label: "Haven't started KYC" },
  { key: "kyc_pending", label: "KYC under review" },
  { key: "kyc_approved", label: "Verified merchants" },
  { key: "plan_starter", label: "Starter plan" },
  { key: "plan_plus", label: "Plus plan" },
  { key: "plan_pro", label: "Pro plan" },
  { key: "expiring_7d", label: "Plan ends within 7 days" },
  { key: "lapsed", label: "Paid plan lapsed" },
]
const SEV: Record<string, string> = { info: "bg-indigo-50 text-indigo-700", success: "bg-emerald-50 text-emerald-700", warning: "bg-amber-50 text-amber-700", critical: "bg-rose-50 text-rose-700" }

export default function AdminNotificationsPage() {
  const admin = useAdmin()
  const [rows, setRows] = useState<any[] | null>(null)
  const [f, setF] = useState({ segment: "all", title: "", body: "", severity: "info", email: false })
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = () => adminFetch("/api/admin/notifications").then(({ ok, data }) => setRows(ok ? data.rows : []))
  useEffect(() => { load() }, [])

  const send = async () => {
    setBusy(true)
    const { ok, data } = await adminFetch("/api/admin/notifications", { method: "POST", json: f })
    setBusy(false); setConfirm(false)
    if (!ok) return toast.error(data.error || "Couldn't send.")
    toast.success(`Sent to ${data.sent} merchant${data.sent === 1 ? "" : "s"}.`)
    setF({ ...f, title: "", body: "" }); load()
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-bold tracking-tight text-slate-900">Notifications</h1>
        <p className="text-[13px] text-slate-500">Messages appear in the merchant's dashboard bell, and optionally by email.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-5">
        {can(admin?.role, "notifications.broadcast") && (
          <Panel title="Broadcast to merchants" className="lg:col-span-2">
            <div className="space-y-3 p-5">
              <select value={f.segment} onChange={(e) => setF({ ...f, segment: e.target.value })} className={inputCls}>{SEGMENTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
              <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={160} placeholder="Title" className={inputCls} />
              <textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} maxLength={2000} rows={5} placeholder="Message" className={cn(inputCls, "resize-none")} />
              <select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })} className={inputCls}>
                <option value="info">Info</option><option value="success">Success</option><option value="warning">Warning</option><option value="critical">Critical</option>
              </select>
              <label className="flex items-center gap-2 text-[12px] text-slate-600"><input type="checkbox" checked={f.email} onChange={(e) => setF({ ...f, email: e.target.checked })} /> Also send by email (max 2,000)</label>
              <button disabled={f.title.trim().length < 3} onClick={() => setConfirm(true)} className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-[13px] font-bold text-white hover:bg-indigo-700 disabled:opacity-50"><Send className="h-4 w-4" /> Review & send</button>
            </div>
          </Panel>
        )}
        <Panel title="Recently sent" className={can(admin?.role, "notifications.broadcast") ? "lg:col-span-3" : "lg:col-span-5"}>
          {!rows ? <div className="space-y-2 p-5">{Array.from({ length: 6 }).map((_, i) => <Bone key={i} className="h-10" />)}</div> : rows.length === 0 ? <p className="p-5 text-[13px] text-slate-500">Nothing sent yet.</p> : (
            <ul className="max-h-[640px] divide-y divide-slate-50 overflow-y-auto">
              {rows.map((n) => (
                <li key={n.id} className="flex items-start justify-between gap-3 px-5 py-3">
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-semibold text-slate-800">{n.title}</span>
                    <span className="text-[11px] text-slate-500"><Link href={`/admin/merchants/${n.merchant?.id}`} className="hover:text-indigo-600">{n.merchant?.business_name}</Link> · {n.kind.replace(/_/g, " ")} · {dateFmt(n.created_at, true)}{n.emailed ? " · emailed" : ""}</span>
                  </span>
                  <span className="flex shrink-0 gap-1.5"><Pill className={SEV[n.severity]}>{n.severity}</Pill><Pill className={n.read_at ? "bg-slate-100 text-slate-500" : "bg-slate-900 text-white"}>{n.read_at ? "Read" : "Unread"}</Pill></span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Send this broadcast?">
        <p className="text-[13px] text-slate-600">“{f.title}” goes to <b>{SEGMENTS.find((s) => s.key === f.segment)?.label.toLowerCase()}</b>{f.email ? " by email and in the dashboard" : " in the dashboard"}. This can't be unsent.</p>
        <button disabled={busy} onClick={send} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-[13px] font-bold text-white hover:bg-indigo-700 disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />} Send now</button>
      </Dialog>
    </div>
  )
}
