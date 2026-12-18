"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { toast } from "sonner"
import {
  BadgeCheck, CalendarDays, Check, Loader2, Mail, Phone, Plus, Store, Trash2, Upload, UserRound, X,
} from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { Bone } from "@/components/dashboard/skeletons"
import { Badge, DetailRow, DetailRows, EmptyState, IdentityRow, OptionRow, PageHeader, Panel, Section, Tabs, btn, table } from "@/components/dashboard/kit"
import { cn, formatDate, formatDateTime } from "@/lib/utils"
import { MAX_OWNED_STORES, STORE_ROLE_LABEL } from "@/lib/stores"
import { Modal, SecuritySettings } from "@/components/dashboard/account-security"

const TABS = [
  { key: "profile", label: "Profile" },
  { key: "security", label: "Security" },
  { key: "stores", label: "Your stores" },
] as const
type TabKey = (typeof TABS)[number]["key"]

export default function AccountPage() {
  return <Suspense fallback={null}><Account /></Suspense>
}

function Account() {
  const params = useSearchParams()
  const router = useRouter()
  const tab = (TABS.find((t) => t.key === params.get("tab"))?.key || "profile") as TabKey
  const { user } = useMerchant()

  if (!user) return <div className="mx-auto max-w-5xl space-y-6"><Bone className="h-8 w-40" /><Bone className="h-64 w-full rounded-2xl" /></div>

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      <PageHeader title="Your account" description="Your name, photo and sign-in. These belong to you, not to a store, and follow you across every store you open." />
      <Tabs value={tab} onChange={(t) => router.replace(`/dashboard/account${t === "profile" ? "" : `?tab=${t}`}`)} options={TABS.map((t) => ({ value: t.key, label: t.label }))} />
      {tab === "profile" && <ProfileTab />}
      {tab === "security" && <SecurityTab />}
      {tab === "stores" && <StoresTab />}
    </div>
  )
}

/* ── Profile ───────────────────────────────────────────────────────────────────────────── */

const PHONE_RE = /^\+?[0-9\s-]{7,20}$/

function ProfileTab() {
  const supabase = useMemo(() => createClient(), [])
  const { user, merchant, role, refreshMerchant } = useMerchant()
  const meta = user?.user_metadata || {}
  const [editing, setEditing] = useState<"name" | "phone" | null>(null)
  const [value, setValue] = useState("")
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const name = String(meta.full_name || "").trim()
  const photo = meta.avatar_url as string | undefined
  const isOwner = !!user && merchant?.user_id === user.id
  const roleLabel = isOwner ? "Owner" : STORE_ROLE_LABEL[role] || role

  const startEdit = (f: "name" | "phone") => { setEditing(f); setValue(f === "name" ? name : String(meta.phone || "")) }

  const save = async () => {
    const v = value.trim()
    if (editing === "name" && (v.length < 2 || v.length > 100)) return toast.error("Enter your full name (2 to 100 characters).")
    if (editing === "phone" && v && !PHONE_RE.test(v)) return toast.error("Enter a valid phone number.")
    setSaving(true)
    const { error } = await supabase.auth.updateUser({ data: editing === "name" ? { full_name: v } : { phone: v || null } })
    setSaving(false)
    if (error) return toast.error("Couldn't save. Try again.")
    setEditing(null)
    toast.success(editing === "name" ? "Name updated" : "Phone number updated")
    refreshMerchant()
  }

  const upload = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) return toast.error("Use a photo under 2 MB.")
    setUploading(true)
    const body = new FormData()
    body.append("file", file)
    const res = await fetch("/api/account/avatar", { method: "POST", body })
    const data = await res.json().catch(() => ({}))
    setUploading(false)
    if (!res.ok) return toast.error(data.error || "Couldn't upload the photo.")
    await supabase.auth.refreshSession()
    toast.success("Photo updated")
    refreshMerchant()
  }

  const removePhoto = async () => {
    setUploading(true)
    await fetch("/api/account/avatar", { method: "DELETE" })
    await supabase.auth.refreshSession()
    setUploading(false)
    toast.success("Photo removed")
    refreshMerchant()
  }

  const editor = (type: string, placeholder: string) => (
    <form onSubmit={(e) => { e.preventDefault(); save() }} className="flex items-center gap-2">
      <input autoFocus type={type} value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} maxLength={100}
        onKeyDown={(e) => { if (e.key === "Escape") setEditing(null) }}
        className="h-9 w-full max-w-sm rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50" />
      <button type="submit" disabled={saving} aria-label="Save" className={cn(btn.icon, "border-indigo-200 text-[#6366F1]")}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}</button>
      <button type="button" onClick={() => setEditing(null)} aria-label="Cancel" className={btn.icon}><X className="h-4 w-4" /></button>
    </form>
  )
  const editBtn = (f: "name" | "phone", has: boolean) => (
    <button onClick={() => startEdit(f)} className="font-medium text-[#6366F1] hover:underline">{has ? "Edit" : "Add"}</button>
  )

  return (
    <div className="space-y-8">
      <IdentityRow
        media={photo
          ? <img src={photo} alt="" className="h-full w-full rounded-[inherit] object-cover" />
          : <span className="text-[18px] font-bold text-[#6366F1]">{(name || user?.email || "?").trim().slice(0, 1).toUpperCase()}</span>}
        title="Profile photo"
        subtitle="PNG, JPG or WebP, up to 2 MB. Teammates see it next to your replies."
        action={
          <div className="flex items-center gap-2">
            {photo && <button onClick={removePhoto} disabled={uploading} className={btn.ghost}>Remove</button>}
            <button onClick={() => fileRef.current?.click()} disabled={uploading} className={btn.secondary}>
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} {photo ? "Update photo" : "Upload photo"}
            </button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f) }} />
          </div>
        } />

      <Section title="Details">
        <DetailRows>
          <DetailRow icon={UserRound} label="Full name" action={editing !== "name" && editBtn("name", !!name)}>
            {editing === "name" ? editor("text", "Your full name") : name || <span className="font-normal text-slate-400">Not set</span>}
          </DetailRow>
          <DetailRow icon={Mail} label="Email" hint={editing ? undefined : "Permanent. Support can change it."}>
            <span className="inline-flex flex-wrap items-center gap-2">{user?.email}{user?.email_confirmed_at && <Badge dot tone="green">Verified</Badge>}</span>
          </DetailRow>
          <DetailRow icon={Phone} label="Phone" hint={editing !== "phone" ? "Only used to reach you about your account." : undefined} action={editing !== "phone" && editBtn("phone", !!meta.phone)}>
            {editing === "phone" ? editor("tel", "+977 98XXXXXXXX") : meta.phone || <span className="font-normal text-slate-400">Not set</span>}
          </DetailRow>
          <DetailRow icon={BadgeCheck} label="Role" hint={`In ${merchant?.business_name || "this store"}. ${isOwner ? "You own it." : "Admins change roles."}`}>{roleLabel}</DetailRow>
          <DetailRow icon={CalendarDays} label="Member since">{user?.created_at ? formatDate(user.created_at) : "Not recorded"}</DetailRow>
        </DetailRows>
      </Section>

      <CloseAccount />
    </div>
  )
}

/* ── Close account ─────────────────────────────────────────────────────────────────────── */

function CloseAccount() {
  const router = useRouter()
  const { user, stores } = useMerchant()
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState("")
  const [reason, setReason] = useState("")
  const [sending, setSending] = useState(false)
  const owned = stores.filter((s) => s.access === "owner")

  const send = async () => {
    setSending(true)
    const res = await fetch("/api/account/close", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm, reason }) })
    const d = await res.json().catch(() => ({}))
    setSending(false)
    if (!res.ok) return toast.error(d.error || "Couldn't send the request.")
    setOpen(false)
    toast.success(d.existing ? "You've already asked. Here's your request." : "Request sent. We've confirmed the details in a support ticket.")
    router.push(`/dashboard/support?t=${d.id}`)
  }

  return (
    <Section title="Close your account" description="Permanently deletes your sign-in and every store you own. We confirm the details with you in a support ticket first.">
      <Panel className="border-rose-200/70">
        <OptionRow icon={Trash2} title="Delete account and data" description={owned.length ? `Includes ${owned.length === 1 ? "your store" : `your ${owned.length} stores`} (${owned.map((s) => s.name).join(", ")}) and all their data. This can't be undone.` : "Deletes your sign-in and profile. This can't be undone."}
          action={<button onClick={() => { setConfirm(""); setReason(""); setOpen(true) }} className={btn.danger}><Trash2 className="h-4 w-4" /> Request deletion</button>} />
      </Panel>
      <Modal open={open} onClose={() => setOpen(false)} title="Delete your Torcia account?" description="We'll open a support ticket right away confirming exactly what gets deleted."
        footer={<><button onClick={() => setOpen(false)} className={btn.secondary}>Keep my account</button><button onClick={send} disabled={sending || confirm !== "DELETE"} className={btn.danger}>{sending && <Loader2 className="h-4 w-4 animate-spin" />}Request deletion</button></>}>
        <div className="space-y-4 text-[13px] text-slate-600">
          <ul className="space-y-1.5 rounded-xl border border-rose-100 bg-rose-50/60 p-3.5 text-rose-900">
            <li>• Your sign-in, profile and two-factor settings ({user?.email})</li>
            {owned.length > 0 && <li>• {owned.length === 1 ? "Your store" : `Your ${owned.length} stores`}: <b>{owned.map((s) => s.name).join(", ")}</b>, with products, orders, customers, chats, invoices and channels</li>}
            <li>• Any plan is cancelled. Records the law requires us to keep are kept without your profile.</li>
          </ul>
          <p>We complete it within 7 days. Reply &quot;Cancel&quot; on the ticket before then and nothing is deleted.</p>
          <label className="block text-[12px] font-medium text-slate-600">Why are you leaving? <span className="font-normal text-slate-400">(optional)</span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} rows={2} className="mt-1.5 w-full resize-none rounded-xl border border-slate-200 px-3.5 py-2.5 text-[13px] outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50" />
          </label>
          <label className="block text-[12px] font-medium text-slate-600">Type <b className="font-mono text-rose-600">DELETE</b> to confirm
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono text-[13px] outline-none focus:border-rose-300 focus:ring-4 focus:ring-rose-50" />
          </label>
        </div>
      </Modal>
    </Section>
  )
}

function SecurityTab() {
  return <SecuritySettings />
}

/* ── Stores (organizations) ────────────────────────────────────────────────────────────── */

type StoreRow = { id: string; name: string; category: string; country: string; role: string; plan: string; createdAt: string; verified: boolean; suspended: boolean; setupDone: boolean }

function StoresTab() {
  const { merchant, switchStore } = useMerchant()
  const [stores, setStores] = useState<StoreRow[] | null>(null)
  const [max, setMax] = useState(MAX_OWNED_STORES)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch("/api/stores")
    const data = await res.json().catch(() => ({}))
    if (!res.ok) { toast.error("Couldn't load your stores."); setStores([]); return }
    setStores(data.stores || [])
    setMax(data.maxOwned || MAX_OWNED_STORES)
  }, [])
  useEffect(() => { load() }, [load])

  const open = async (s: StoreRow) => {
    setBusy(s.id)
    try { await switchStore(s.id, s.setupDone ? "/dashboard" : "/onboarding") } catch (e) { toast.error((e as Error).message); setBusy(null) }
  }

  if (!stores) return <Bone className="h-48 w-full rounded-2xl" />
  const owned = stores.filter((s) => s.role === "owner").length
  const canAdd = owned < max

  return (
    <div className="space-y-8">
      <Section title="Stores" description={`Each store has its own channels, products, team, plan and billing. You own ${owned} of ${max} allowed.`}
        right={canAdd ? <Link href="/onboarding?new=1" className={btn.primary}><Plus className="h-4 w-4" /> Add a store</Link> : <span className="text-[12px] text-slate-400">Store limit reached</span>}>
        <Panel>
          {stores.length === 0 ? (
            <EmptyState icon={Store} title="No stores yet" body="Create your first store to start answering customers." action={<Link href="/onboarding" className={btn.primary}><Plus className="h-4 w-4" /> Create a store</Link>} />
          ) : (
            <div className={table.wrap}>
              <table className={cn(table.table, "min-w-[680px]")}>
                <thead><tr className={table.headRow}>
                  <th className={table.th}>Store</th><th className={table.th}>Your role</th><th className={table.th}>Plan</th><th className={table.th}>Status</th><th className={table.th}>Created</th><th className={cn(table.th, "text-right")}><span className="sr-only">Open</span></th>
                </tr></thead>
                <tbody className={table.body}>
                  {stores.map((s) => {
                    const current = s.id === merchant?.id
                    return (
                      <tr key={s.id} className={table.row}>
                        <td className={table.td}>
                          <div className="flex items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-[12px] font-bold text-[#6366F1] ring-1 ring-inset ring-indigo-100">{s.name.trim().slice(0, 2).toUpperCase()}</span>
                            <div className="min-w-0"><p className="truncate font-semibold text-slate-900">{s.name}</p><p className="truncate text-[12px] text-slate-400">{s.country}</p></div>
                          </div>
                        </td>
                        <td className={table.td}>{STORE_ROLE_LABEL[s.role] || s.role}</td>
                        <td className={table.td}><Badge tone="indigo">{s.plan}</Badge></td>
                        <td className={table.td}>
                          {s.suspended ? <Badge dot tone="rose">Suspended</Badge>
                            : !s.setupDone ? <Badge dot tone="amber">Setup unfinished</Badge>
                              : s.verified ? <Badge dot tone="green">Verified</Badge> : <Badge dot tone="slate">Active</Badge>}
                        </td>
                        <td className={cn(table.td, "whitespace-nowrap text-slate-500")}>{formatDate(s.createdAt)}</td>
                        <td className={cn(table.td, "text-right")}>
                          {current ? <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[#6366F1]"><Check className="h-3.5 w-3.5" /> Current</span>
                            : <button onClick={() => open(s)} disabled={!!busy} className={btn.secondary}>{busy === s.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{s.setupDone ? "Open" : "Finish setup"}</button>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </Section>
      <p className="text-[12px] text-slate-400">To leave a store you were invited to, ask one of its admins to remove you. To close a store you own, contact support.</p>
    </div>
  )
}
