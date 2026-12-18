"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Users, Edit2, MessageSquare, Loader2, X, Mail, Tag, ShoppingBag, Download, ArrowUpDown } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { useMerchant } from "@/lib/merchant-context"
import { formatMoney, formatDate, formatPhone, cn } from "@/lib/utils"
import { PageHeaderSkeleton, TableSkeleton, Bone } from "@/components/dashboard/skeletons"
import { Pager, pageRange, safeSearch } from "@/components/dashboard/pager"
import { Avatar, Badge, EmptyState, FilterSelect, PageHeader, Panel, PanelHead, SearchInput, Toolbar, btn, downloadCsv, table } from "@/components/dashboard/kit"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet"

const CHANNEL_ICON: Record<string, string> = {
  whatsapp: "https://upload.wikimedia.org/wikipedia/commons/6/6b/WhatsApp.svg",
  instagram: "https://upload.wikimedia.org/wikipedia/commons/e/e7/Instagram_logo_2016.svg",
  messenger: "https://upload.wikimedia.org/wikipedia/commons/b/be/Facebook_Messenger_logo_2020.svg",
  tiktok: "https://upload.wikimedia.org/wikipedia/en/a/a9/TikTok_logo.svg",
}

const CHANNELS = [
  { value: "all", label: "All channels" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "messenger", label: "Messenger" },
  { value: "instagram", label: "Instagram" },
  { value: "email", label: "Email" },
] as const
const SORTS = [
  { value: "recent", label: "Recently active" },
  { value: "newest", label: "Newest first" },
  { value: "name", label: "Name A–Z" },
] as const
type ChannelFilter = (typeof CHANNELS)[number]["value"]
type SortKey = (typeof SORTS)[number]["value"]

export default function ContactsPage() {
  const supabase = useMemo(() => createClient(), [])
  const { merchant } = useMerchant()
  const [rows, setRows] = useState<any[] | null>(null)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState("")
  const [q, setQ] = useState("")
  const [channel, setChannel] = useState<ChannelFilter>("all")
  const [sort, setSort] = useState<SortKey>("recent")
  const [editing, setEditing] = useState<any>(null)
  const [exporting, setExporting] = useState(false)

  // Debounce typing so we don't query on every keystroke.
  useEffect(() => { const t = setTimeout(() => { setQ(search); setPage(1) }, 300); return () => clearTimeout(t) }, [search])
  useEffect(() => { setPage(1) }, [channel, sort])

  const buildQuery = useCallback((select: string, count?: "exact") => {
    let query = supabase.from("contacts").select(select, count ? { count } : undefined).eq("merchant_id", merchant!.id)
    const s = safeSearch(q)
    if (s) query = query.or(`name.ilike.%${s}%,phone.ilike.%${s}%,address.ilike.%${s}%,email.ilike.%${s}%`)
    if (channel === "email") query = query.in("platform", ["email", "gmail"])
    else if (channel !== "all") query = query.eq("platform", channel)
    if (sort === "name") return query.order("name", { ascending: true, nullsFirst: false })
    if (sort === "newest") return query.order("created_at", { ascending: false })
    return query.order("last_seen_at", { ascending: false, nullsFirst: false })
  }, [supabase, merchant, q, channel, sort])

  const load = useCallback(async () => {
    if (!merchant) return
    setRows(null)
    const [from, to] = pageRange(page)
    const { data, count, error } = await buildQuery("*", "exact").range(from, to)
    if (error) toast.error("Couldn't load customers.")
    setRows(data || [])
    setTotal(count || 0)
  }, [merchant, page, buildQuery])

  useEffect(() => { load() }, [load])

  const exportCsv = async () => {
    setExporting(true)
    const { data, error } = await buildQuery("name, phone, email, address, city, platform, tags, last_seen_at, created_at").limit(5000)
    setExporting(false)
    if (error) return toast.error("Couldn't export customers.")
    downloadCsv(`customers-${new Date().toISOString().slice(0, 10)}.csv`, ["Name", "Phone", "Email", "Address", "City", "Channel", "Tags", "Last seen", "Added"],
      (data || []).map((c: any) => [c.name, c.phone, c.email, c.address, c.city, c.platform, (c.tags || []).join(" "), c.last_seen_at, c.created_at]))
  }

  if (!merchant) return <div className="mx-auto max-w-6xl space-y-6"><PageHeaderSkeleton /><TableSkeleton rows={10} cols={5} /></div>
  const filtered = !!q || channel !== "all"

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-12">
      <PageHeader title="Customers" description="Everyone who has messaged your store. Customers are added automatically on every channel."
        actions={<button onClick={exportCsv} disabled={exporting || total === 0} className={btn.secondary}>{exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Export</button>} />

      <Toolbar right={<FilterSelect label="Sort customers" value={sort} onChange={setSort} options={[...SORTS]} icon={ArrowUpDown} />}>
        <SearchInput value={search} onChange={setSearch} placeholder="Search name, phone, email or address" />
        <FilterSelect label="Channel" value={channel} onChange={setChannel} options={[...CHANNELS]} />
        {filtered && <button onClick={() => { setSearch(""); setChannel("all") }} className={btn.ghost}>Clear filters</button>}
      </Toolbar>

      <Panel>
        <PanelHead title={`${total.toLocaleString()} customer${total === 1 ? "" : "s"}`} right={filtered ? "Filtered" : undefined} />
        {rows === null ? (
          <div className="space-y-3 p-5">{Array.from({ length: 6 }).map((_, i) => <Bone key={i} className="h-11 w-full" />)}</div>
        ) : rows.length === 0 ? (
          <EmptyState icon={Users} title={filtered ? "No customers match these filters" : "No customers yet"}
            body={filtered ? "Try a different name, number or channel." : "Customers appear here when they message your store on any channel."} />
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead><tr className={table.headRow}>
                <th className={table.th}>Customer</th><th className={table.th}>Contact</th><th className={table.th}>Address</th>
                <th className={table.th}>Channel</th><th className={table.th}>Last seen</th><th className={cn(table.th, "text-right")}><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody className={table.body}>
                {rows.map((c) => (
                  <tr key={c.id} className={table.row}>
                    <td className={table.td}>
                      <button onClick={() => setEditing(c)} className="flex items-center gap-3 text-left">
                        <Avatar name={c.name} />
                        <span className="min-w-0">
                          <span className="block font-semibold text-slate-900 hover:text-[#6366F1]">{c.name || "Unknown customer"}</span>
                          {Array.isArray(c.tags) && c.tags.length > 0 && (
                            <span className="mt-0.5 flex flex-wrap gap-1">{c.tags.slice(0, 3).map((t: string) => <Badge key={t} tone={t === "vip" ? "violet" : "slate"}>{t}</Badge>)}</span>
                          )}
                        </span>
                      </button>
                    </td>
                    <td className={table.td}>
                      <span className="block text-slate-700">{formatPhone(c.phone)}</span>
                      {c.email && <span className="block text-[12px] text-slate-400">{c.email}</span>}
                    </td>
                    <td className={table.td}><span className="block max-w-[220px] truncate text-slate-600">{[c.address, c.city].filter(Boolean).join(", ") || <span className="text-slate-300">—</span>}</span></td>
                    <td className={table.td}>
                      {c.platform ? (
                        <span className="inline-flex items-center gap-1.5 capitalize text-slate-600">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {CHANNEL_ICON[c.platform] ? <img src={CHANNEL_ICON[c.platform]} alt="" className="h-4 w-4" /> : <Mail className="h-4 w-4 text-slate-400" />} {c.platform === "gmail" ? "email" : c.platform}
                        </span>
                      ) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className={cn(table.td, "whitespace-nowrap text-slate-500")}>{c.last_seen_at ? formatDate(c.last_seen_at) : "—"}</td>
                    <td className={cn(table.td, "text-right")}>
                      <div className="flex items-center justify-end gap-1.5">
                        <Link href={`/dashboard/inbox?contact=${c.id}`} aria-label={`Open chat with ${c.name || "customer"}`} title="Open chat" className={btn.icon}><MessageSquare className="h-4 w-4" /></Link>
                        <button onClick={() => setEditing(c)} aria-label={`Edit ${c.name || "customer"}`} title="Edit" className={btn.icon}><Edit2 className="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} total={total} onPage={setPage} />
      </Panel>

      <CustomerSheet contact={editing} onClose={() => setEditing(null)} onSaved={(c) => setRows((list) => list?.map((x) => (x.id === c.id ? { ...x, ...c } : x)) || list)} />
    </div>
  )
}

function CustomerSheet({ contact, onClose, onSaved }: { contact: any; onClose: () => void; onSaved: (c: any) => void }) {
  const supabase = useMemo(() => createClient(), [])
  const [f, setF] = useState({ name: "", email: "", address: "", city: "", notes: "", tags: [] as string[] })
  const [tag, setTag] = useState("")
  const [saving, setSaving] = useState(false)
  const [orders, setOrders] = useState<any[] | null>(null)

  useEffect(() => {
    if (!contact) return
    setF({ name: contact.name || "", email: contact.email || "", address: contact.address || "", city: contact.city || "", notes: contact.notes || "", tags: Array.isArray(contact.tags) ? contact.tags : [] })
    setOrders(null)
    supabase.from("orders").select("id, amount, status, created_at").eq("contact_id", contact.id).order("created_at", { ascending: false }).limit(5)
      .then(({ data }) => setOrders(data || []))
  }, [contact?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const emailOk = !f.email || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())
  const addTag = () => {
    const t = tag.trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").slice(0, 24)
    if (t && !f.tags.includes(t) && f.tags.length < 10) setF({ ...f, tags: [...f.tags, t] })
    setTag("")
  }

  const save = async () => {
    if (!contact || !emailOk) return
    setSaving(true)
    const patch = {
      name: f.name.trim().slice(0, 120) || null, email: f.email.trim().toLowerCase() || null, address: f.address.trim().slice(0, 300) || null,
      city: f.city.trim().slice(0, 80) || null, notes: f.notes.trim().slice(0, 2000) || null, tags: f.tags, updated_at: new Date().toISOString(),
    }
    const { error } = await supabase.from("contacts").update(patch).eq("id", contact.id)
    setSaving(false)
    if (error) return toast.error("Couldn't save the customer.")
    onSaved({ id: contact.id, ...patch })
    toast.success("Customer updated. Torcia AI will use the new name and address.")
    onClose()
  }

  const input = "w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[13px] focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
  const paidTotal = (orders || []).filter((o) => ["paid", "processing", "shipped", "delivered"].includes(o.status)).reduce((s, o) => s + Number(o.amount || 0), 0)

  return (
    <Sheet open={!!contact} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto p-0 sm:max-w-[460px]">
        <SheetHeader className="border-b border-slate-100 px-6 py-5">
          <SheetTitle>Edit customer</SheetTitle>
          <SheetDescription>{formatPhone(contact?.phone)} · {contact?.platform || "unknown channel"}</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-6 py-5">
          <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Name</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} className={input} /></label>
          <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Email</span>
            <input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} maxLength={160} className={cn(input, !emailOk && "border-rose-300")} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Delivery address</span><input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={300} className={input} /></label>
            <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">City</span><input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} maxLength={80} className={input} /></label>
          </div>
          <div>
            <span className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-slate-700"><Tag className="h-3.5 w-3.5" /> Tags <span className="font-normal text-slate-400">(e.g. vip, wholesale · "opted_out" stops broadcasts)</span></span>
            <div className="flex flex-wrap gap-1.5">
              {f.tags.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[12px] font-semibold text-slate-700">{t}
                  <button onClick={() => setF({ ...f, tags: f.tags.filter((x) => x !== t) })} aria-label={`Remove ${t}`} className="text-slate-400 hover:text-rose-500"><X className="h-3 w-3" /></button></span>
              ))}
              <input value={tag} onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag() } }} onBlur={addTag}
                placeholder="Add tag" className="w-24 rounded-full border border-dashed border-slate-300 px-2.5 py-1 text-[12px] focus:outline-none" />
            </div>
          </div>
          <label className="block"><span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Private notes</span>
            <textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={4} maxLength={2000} placeholder="Only your team sees this" className={cn(input, "resize-none")} /></label>

          <div className="rounded-2xl border border-slate-100 p-4">
            <p className="mb-2 flex items-center gap-1.5 text-[12px] font-bold text-slate-700"><ShoppingBag className="h-3.5 w-3.5" /> Recent orders</p>
            {orders === null ? <Bone className="h-10" /> : orders.length === 0 ? <p className="text-[12px] text-slate-500">No orders yet.</p> : (
              <>
                <ul className="space-y-1.5 text-[12px]">{orders.map((o) => (
                  <li key={o.id} className="flex justify-between"><Link href={`/dashboard/orders?o=${o.id}`} className="font-mono text-slate-500 hover:text-[#6366F1]">#{o.id.slice(0, 8).toUpperCase()}</Link>
                    <span className="capitalize text-slate-500">{String(o.status).replace("_", " ")}</span><span className="font-semibold text-slate-800">{formatMoney(o.amount)}</span></li>
                ))}</ul>
                <p className="mt-2 border-t border-slate-100 pt-2 text-[12px] text-slate-500">Paid total (recent): <b className="text-slate-800">{formatMoney(paidTotal)}</b></p>
              </>
            )}
          </div>

          <div className="flex gap-3 pt-2">
            <button onClick={onClose} className="flex-1 rounded-xl bg-slate-100 py-2.5 text-[13px] font-bold text-slate-600 hover:bg-slate-200">Cancel</button>
            <button onClick={save} disabled={saving || !emailOk} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#6366F1] py-2.5 text-[13px] font-bold text-white hover:bg-indigo-600 disabled:opacity-50">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save
            </button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
