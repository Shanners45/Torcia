"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { UserPlus } from "lucide-react"
import { adminFetch, Bone, dateFmt, Dialog, inputCls, Panel, Pill, StepUpDialog } from "@/components/admin/ui"
import { ROLE_LABEL, type AdminRole } from "@/lib/admin/permissions"

const ROLE_DESC: Record<AdminRole, string> = {
  super_admin: "Everything, including staff and plan changes",
  admin: "Merchants, KYC decisions, suspensions, limits, broadcasts",
  finance: "Subscriptions and plan changes, read merchants",
  support: "Read merchants and KYC documents, message merchants",
}

export default function AdminsPage() {
  const [d, setD] = useState<{ rows: any[]; me: string } | null>(null)
  const [add, setAdd] = useState(false)
  const [form, setForm] = useState({ name: "", email: "", role: "support" as AdminRole })
  const [pending, setPending] = useState<null | { kind: "add" } | { kind: "patch"; userId: string; role?: AdminRole; status?: "active" | "blocked" }>(null)

  const load = () => adminFetch("/api/admin/admins").then(({ ok, data }) => ok && setD(data as any))
  useEffect(() => { load() }, [])

  const run = async (code: string) => {
    if (!pending) return null
    const { ok, data } = pending.kind === "add"
      ? await adminFetch("/api/admin/admins", { method: "POST", json: { ...form, code } })
      : await adminFetch("/api/admin/admins", { method: "PATCH", json: { userId: pending.userId, role: pending.role, status: pending.status, code } })
    if (!ok) return data.error || "Couldn't save."
    toast.success(pending.kind === "add" ? "Staff member added. They'll set up 2FA on first sign-in." : "Updated.")
    setAdd(false); setForm({ name: "", email: "", role: "support" }); load()
    return null
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-slate-900">Staff</h1>
          <p className="text-[13px] text-slate-500">Torcia team members with admin access. Two-factor sign-in is mandatory for everyone.</p>
        </div>
        <button onClick={() => setAdd(true)} className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-[13px] font-bold text-white hover:bg-slate-800"><UserPlus className="h-4 w-4" /> Add staff</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(Object.keys(ROLE_DESC) as AdminRole[]).map((r) => (
          <div key={r} className="rounded-2xl border border-slate-200/70 bg-white p-4"><p className="text-[13px] font-bold text-slate-900">{ROLE_LABEL[r]}</p><p className="mt-1 text-[12px] text-slate-500">{ROLE_DESC[r]}</p></div>
        ))}
      </div>
      <Panel>
        {!d ? <div className="p-5"><Bone className="h-40" /></div> : (
          <ul className="divide-y divide-slate-50">
            {d.rows.map((a) => {
              const me = a.user_id === d.me
              return (
                <li key={a.user_id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                  <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold text-slate-800">{a.name}{me && <span className="ml-1.5 text-[11px] font-normal text-slate-400">(you)</span>}</span><span className="text-[12px] text-slate-500">{a.email} · last seen {dateFmt(a.last_seen_at, true)}</span></span>
                  {a.status === "blocked" && <Pill className="bg-rose-50 text-rose-700">Blocked</Pill>}
                  <select disabled={me} value={a.role} onChange={(e) => setPending({ kind: "patch", userId: a.user_id, role: e.target.value as AdminRole })} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] font-semibold disabled:opacity-60">
                    {(Object.keys(ROLE_LABEL) as AdminRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                  </select>
                  {!me && <button onClick={() => setPending({ kind: "patch", userId: a.user_id, status: a.status === "blocked" ? "active" : "blocked" })} className={`rounded-lg px-2.5 py-1.5 text-[12px] font-bold ${a.status === "blocked" ? "text-emerald-700 hover:bg-emerald-50" : "text-rose-600 hover:bg-rose-50"}`}>{a.status === "blocked" ? "Unblock" : "Block"}</button>}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
      <Dialog open={add} onClose={() => setAdd(false)} title="Add staff member">
        <div className="space-y-3">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Full name" className={inputCls} />
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Work email" className={inputCls} />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as AdminRole })} className={inputCls}>{(Object.keys(ROLE_LABEL) as AdminRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}: {ROLE_DESC[r]}</option>)}</select>
          <button disabled={form.name.trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)} onClick={() => setPending({ kind: "add" })} className="w-full rounded-xl bg-slate-900 py-2.5 text-[13px] font-bold text-white hover:bg-slate-800 disabled:opacity-50">Continue</button>
        </div>
      </Dialog>
      <StepUpDialog open={!!pending} onClose={() => { setPending(null); load() }} action={run} title="Confirm staff change" description="Enter a fresh code from your authenticator app." />
    </div>
  )
}
