"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { UserPlus, Shield, ShoppingBag, Trash2, Loader2, Crown, Check, X, Lock, Users } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { PageHeaderSkeleton, TableSkeleton } from "@/components/dashboard/skeletons"
import { cn, timeAgo } from "@/lib/utils"
import { Avatar, Badge, DetailGrid, EmptyState, FilterSelect, OptionRow, PageHeader, Panel, SearchInput, Section, Toolbar, btn, table, type Tone } from "@/components/dashboard/kit"

const ROLES = [
  { key: "admin", label: "Admin", desc: "Everything except billing ownership. Can manage sub-admins and order managers.", icon: Crown, color: "text-amber-500", chip: "bg-amber-50 text-amber-700 ring-amber-200", tone: "amber" as Tone },
  { key: "sub_admin", label: "Sub-admin", desc: "Inbox, orders, customers, products and payments.", icon: Shield, color: "text-indigo-500", chip: "bg-indigo-50 text-indigo-700 ring-indigo-200", tone: "indigo" as Tone },
  { key: "order_manager", label: "Order manager", desc: "Orders only: pack, ship and update customers.", icon: ShoppingBag, color: "text-emerald-500", chip: "bg-emerald-50 text-emerald-700 ring-emerald-200", tone: "green" as Tone },
] as const

type Member = { id: string; name: string; email: string; role: string; status: string; created_at: string; user_id?: string }

export default function TeamPage() {
  const supabase = useMemo(() => createClient(), [])
  const { merchant, tier, user } = useMerchant()
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(true)
  const [isOwner, setIsOwner] = useState(false)
  const [showInvite, setShowInvite] = useState(false)
  const [invite, setInvite] = useState({ name: "", email: "", role: "order_manager" })
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<Member | null>(null)
  const [search, setSearch] = useState("")
  const [roleFilter, setRoleFilter] = useState<string>("all")

  const fetchMembers = useCallback(async () => {
    if (!merchant) return
    const { data, error } = await supabase.from("team_members").select("*").eq("merchant_id", merchant.id).order("created_at", { ascending: true })
    if (error) toast.error("Couldn't load your team.")
    setMembers((data as Member[]) || [])
    setLoading(false)
  }, [merchant, supabase])

  useEffect(() => {
    if (!merchant) return
    setIsOwner(!!user && merchant.user_id === user.id)
    fetchMembers()
  }, [merchant, user, fetchMembers])

  const limit = tier?.max_team_members ?? 0
  const atLimit = limit !== -1 && members.length >= limit
  const myEmail = String(user?.email || "").toLowerCase()

  const canManage = (m: Member) => {
    if (String(m.email).toLowerCase() === myEmail || m.user_id === user?.id) return false
    return isOwner || m.role !== "admin"
  }

  const handleInvite = async () => {
    setSaving(true)
    try {
      const res = await fetch("/api/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(invite) })
      const data = await res.json()
      if (!res.ok) { toast.error(data.error || "Couldn't add this person."); return }
      setMembers((prev) => [...prev, data.member])
      setShowInvite(false)
      setInvite({ name: "", email: "", role: "order_manager" })
      toast.success(data.emailed ? `${data.member.name} was added and emailed a sign-in link.` : `${data.member.name} was added. Ask them to sign in with ${data.member.email}.`)
    } catch {
      toast.error("Network error. Try again.")
    } finally {
      setSaving(false)
    }
  }

  const changeRole = async (m: Member, role: string) => {
    setBusyId(m.id)
    try {
      const res = await fetch(`/api/team/${m.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role }) })
      const data = await res.json()
      if (!res.ok) { toast.error(data.error || "Couldn't change the role."); return }
      setMembers((prev) => prev.map((x) => (x.id === m.id ? data.member : x)))
      toast.success(`${m.name} is now ${ROLES.find((r) => r.key === role)?.label}.`)
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (m: Member) => {
    setConfirmRemove(null)
    setBusyId(m.id)
    try {
      const res = await fetch(`/api/team/${m.id}`, { method: "DELETE" })
      const data = await res.json()
      if (!res.ok) { toast.error(data.error || "Couldn't remove this person."); return }
      setMembers((prev) => prev.filter((x) => x.id !== m.id))
      toast.success(`${m.name} no longer has access.`)
    } finally {
      setBusyId(null)
    }
  }

  if (loading || !merchant) {
    return <div className="mx-auto max-w-5xl space-y-6"><PageHeaderSkeleton /><TableSkeleton rows={4} cols={4} /></div>
  }

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invite.email.trim())

  const term = search.trim().toLowerCase()
  const shown = members.filter((m) => (roleFilter === "all" || m.role === roleFilter) && (!term || `${m.name} ${m.email}`.toLowerCase().includes(term)))
  const seatsUsed = members.length + 1

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      <PageHeader title="Team access" description="Choose who can use your dashboard and what each person can see."
        actions={<button onClick={() => setShowInvite(true)} disabled={atLimit} title={atLimit ? "Your plan's team limit is reached" : undefined} className={btn.primary}><UserPlus className="h-4 w-4" /> Add team member</button>} />

      <Section title="Seats" description={`${tier?.display_name || "Your"} plan${atLimit ? " · limit reached" : ""}`}
        right={atLimit ? <Link href="/dashboard/billing" className={btn.secondary}>Upgrade</Link> : undefined}>
        <DetailGrid items={[
          { icon: Users, label: "Team members", value: limit === -1 ? `${members.length} · unlimited` : `${members.length} of ${limit}` },
          { icon: Crown, label: "Owner", value: <span className="truncate">{merchant.business_name || "Store owner"}</span> },
          { icon: Shield, label: "Admins", value: members.filter((m) => m.role === "admin").length.toLocaleString() },
          { icon: ShoppingBag, label: "Order managers", value: members.filter((m) => m.role === "order_manager").length.toLocaleString() },
        ]} />
        {limit !== -1 && (
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div className={`h-full rounded-full ${atLimit ? "bg-amber-400" : "bg-[#6366F1]"}`} style={{ width: `${limit > 0 ? Math.min(100, (members.length / limit) * 100) : 100}%` }} />
          </div>
        )}
      </Section>

      <Section title="Members" description={seatsUsed === 1 ? "Only you can sign in to this store right now." : `${seatsUsed} people can sign in to this store, including you.`}>
        <Toolbar>
          <SearchInput value={search} onChange={setSearch} placeholder="Search name or email" />
          <FilterSelect label="Role" value={roleFilter} onChange={setRoleFilter} icon={Shield}
            options={[{ value: "all", label: "All roles" }, ...ROLES.map((r) => ({ value: r.key, label: r.label }))]} />
        </Toolbar>
        <Panel>
          <div className={table.wrap}>
            <table className={cn(table.table, "min-w-[640px]")}>
              <thead><tr className={table.headRow}>
                <th className={table.th}>Member</th><th className={table.th}>Role</th><th className={table.th}>Status</th><th className={table.th}>Added</th><th className={cn(table.th, "text-right")}><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody className={table.body}>
                {roleFilter === "all" && !term && (
                  <tr className={table.row}>
                    <td className={table.td}>
                      <div className="flex items-center gap-3"><Avatar name={merchant.business_name} />
                        <div className="min-w-0"><p className="truncate font-semibold text-slate-900">{merchant.business_name || "Store owner"}</p><p className="truncate text-[12px] text-slate-400">{merchant.email}</p></div></div>
                    </td>
                    <td className={table.td}><Badge tone="amber"><Crown className="h-3 w-3" /> Owner</Badge></td>
                    <td className={table.td}><Badge dot tone="green">Active</Badge></td>
                    <td className={cn(table.td, "text-slate-500")}>—</td>
                    <td className={cn(table.td, "text-right text-[12px] text-slate-400")}>Support can change the owner</td>
                  </tr>
                )}
                {shown.map((m) => {
                  const role = ROLES.find((r) => r.key === m.role) || ROLES[2]
                  const manageable = canManage(m)
                  const isMe = String(m.email).toLowerCase() === myEmail
                  return (
                    <tr key={m.id} className={table.row}>
                      <td className={table.td}>
                        <div className="flex items-center gap-3"><Avatar name={m.name} />
                          <div className="min-w-0"><p className="truncate font-semibold text-slate-900">{m.name}{isMe && <span className="ml-1.5 text-[11px] font-medium text-slate-400">(you)</span>}</p>
                            <p className="truncate text-[12px] text-slate-400">{m.email}</p></div></div>
                      </td>
                      <td className={table.td}>
                        {manageable ? (
                          <FilterSelect label={`Role for ${m.name}`} value={m.role} onChange={(v) => changeRole(m, v)}
                            options={ROLES.filter((r) => isOwner || r.key !== "admin").map((r) => ({ value: r.key as string, label: r.label }))} />
                        ) : <Badge tone={role.tone}>{!isMe && <Lock className="h-3 w-3" />} {role.label}</Badge>}
                      </td>
                      <td className={table.td}>{m.status === "active" ? <Badge dot tone="green">Active</Badge> : <Badge dot tone="amber">Invited</Badge>}</td>
                      <td className={cn(table.td, "whitespace-nowrap text-slate-500")}>{timeAgo(m.created_at)}</td>
                      <td className={cn(table.td, "text-right")}>
                        {manageable && (
                          <button onClick={() => setConfirmRemove(m)} disabled={busyId === m.id} aria-label={`Remove ${m.name}`} title="Remove access" className={cn(btn.icon, "hover:border-rose-300 hover:text-rose-500")}>
                            {busyId === m.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {members.length === 0 ? (
            <EmptyState className="border-t border-slate-100" icon={UserPlus} title="No team members yet" body="Add staff so they can handle orders and chats with their own login."
              action={!atLimit ? <button onClick={() => setShowInvite(true)} className={btn.secondary}><UserPlus className="h-4 w-4" /> Add team member</button> : undefined} />
          ) : shown.length === 0 && <EmptyState className="border-t border-slate-100" icon={Users} title="No one matches these filters" />}
        </Panel>
      </Section>

      <Section title="Roles" description="What each role can do.">
        <Panel className="divide-y divide-slate-100">
          {ROLES.map((r) => <OptionRow key={r.key} icon={r.icon} title={r.label} description={r.desc} />)}
        </Panel>
      </Section>

      {/* Add member */}
      {showInvite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]" onClick={() => setShowInvite(false)}>
          <div className="page-enter w-full max-w-[480px] overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 p-6">
              <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><UserPlus className="h-5 w-5 text-[#6366F1]" /> Add team member</h3>
              <button onClick={() => setShowInvite(false)} aria-label="Close" className="text-slate-400 hover:text-slate-600"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-4 p-6">
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Full name</span>
                <input value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} placeholder="e.g. Ram Sharma" maxLength={80}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-[13px] focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100" />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Email address</span>
                <input type="email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} placeholder="team@example.com" maxLength={160}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-[13px] focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100" />
                <span className="mt-1 block text-[11px] text-slate-400">They sign in with this email. We'll send them a link.</span>
              </label>
              <div>
                <span className="mb-2 block text-[12px] font-semibold text-slate-700">Role</span>
                <div className="space-y-2">
                  {ROLES.filter((r) => isOwner || r.key !== "admin").map((r) => (
                    <button key={r.key} type="button" onClick={() => setInvite({ ...invite, role: r.key })}
                      className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${invite.role === r.key ? "border-indigo-300 bg-indigo-50 ring-2 ring-indigo-100" : "border-slate-200 hover:bg-slate-50"}`}>
                      <r.icon className={`h-4 w-4 ${r.color}`} />
                      <span className="flex-1"><span className="block text-[13px] font-semibold text-slate-800">{r.label}</span><span className="block text-[11px] text-slate-500">{r.desc}</span></span>
                      {invite.role === r.key && <Check className="h-4 w-4 text-indigo-500" />}
                    </button>
                  ))}
                </div>
              </div>
              <button onClick={handleInvite} disabled={saving || invite.name.trim().length < 2 || !emailValid}
                className="flex w-full justify-center rounded-xl bg-[#6366F1] py-3 text-[14px] font-bold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-600 disabled:opacity-50">
                {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : "Add team member"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm removal */}
      {confirmRemove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]" onClick={() => setConfirmRemove(null)}>
          <div className="page-enter w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[16px] font-bold text-slate-900">Remove {confirmRemove.name}?</h3>
            <p className="mt-2 text-[13px] text-slate-500">They'll lose access to your dashboard immediately. Chats assigned to them become unassigned.</p>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setConfirmRemove(null)} className={cn(btn.secondary, "flex-1")}>Cancel</button>
              <button onClick={() => remove(confirmRemove)} className={cn(btn.primary, "flex-1 bg-rose-500 shadow-none hover:bg-rose-600")}>Remove access</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
