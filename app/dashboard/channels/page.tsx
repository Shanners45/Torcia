"use client"

import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { CheckCircle2, AlertTriangle, ChevronDown, Copy, Loader2, Mail, Globe, Plug, Unplug } from "lucide-react"
import { toast } from "sonner"
import { PageHeaderSkeleton, CardGridSkeleton } from "@/components/dashboard/skeletons"
import { cn } from "@/lib/utils"

type Platform = "whatsapp" | "messenger" | "instagram" | "email"
type ChannelStatus = { platform: Platform; connected: boolean; status: "connected" | "reconnect" | "off"; label: string | null; connectedAt: string | null }
type Data = {
  channels: ChannelStatus[]
  canManage: boolean
  restricted: string | null
  config: { metaAppId: string | null; waConfigId: string | null; emailDomain: string | null; dev: boolean }
}

const META: Record<Platform, { name: string; icon: string | null; blurb: string; guide: string[] }> = {
  whatsapp: {
    name: "WhatsApp",
    icon: "https://upload.wikimedia.org/wikipedia/commons/6/6b/WhatsApp.svg",
    blurb: "Customers message your business number; Torcia AI replies, takes orders and sends payment QRs.",
    guide: [
      "Click Connect WhatsApp. A Meta window opens.",
      "Log in to Facebook and choose your business, or create one.",
      "Enter the phone number customers will message. It can't be active in the WhatsApp app at the same time: use a new number, or delete the account from the WhatsApp Business app first.",
      "Confirm the number with the code Meta sends by SMS or call.",
      "The window closes and Torcia AI starts answering on that number.",
    ],
  },
  instagram: {
    name: "Instagram",
    icon: "https://upload.wikimedia.org/wikipedia/commons/e/e7/Instagram_logo_2016.svg",
    blurb: "Answer Instagram DMs from the same inbox, with the same AI.",
    guide: [
      "Your Instagram must be a Professional account (Business or Creator) linked to a Facebook Page.",
      "In the Instagram app: Settings → Messages and story replies → Message controls → Connected tools → turn on “Allow access to messages”.",
      "Click Connect Instagram, log in with the Facebook account that manages that Page, and allow every permission.",
    ],
  },
  messenger: {
    name: "Messenger",
    icon: "https://upload.wikimedia.org/wikipedia/commons/b/be/Facebook_Messenger_logo_2020.svg",
    blurb: "Reply to messages sent to your Facebook Page.",
    guide: [
      "You need to be an admin of your Facebook Page.",
      "Click Connect Messenger, log in, select your Page and allow every permission.",
      "Messages to your Page now arrive in the Torcia inbox.",
    ],
  },
  email: {
    name: "Email",
    icon: null,
    blurb: "Get your own store address. Forward your business email to it and Torcia AI answers emails too.",
    guide: [
      "Click Create my address to get your store's Torcia email address.",
      "In Gmail: Settings → See all settings → Forwarding and POP/IMAP → Add a forwarding address, and paste your Torcia address.",
      "Gmail sends a confirmation code. It appears in your Torcia notifications within a minute; enter it in Gmail.",
      "Choose “Forward a copy of incoming mail” and save. Replies go out from your Torcia address with your store name.",
    ],
  },
}

const ERRORS: Record<string, string> = {
  OnlyAdminsCanConnect: "Only the store owner or an admin can connect channels.",
  ChannelLimit: "Your plan's channel limit is reached. Upgrade in Billing to connect another channel.",
  InvalidState: "The connection link expired. Please try again.",
  AccessDenied: "The connection was cancelled.",
  NoWhatsAppAccount: "No WhatsApp Business account was shared. Please try again and select one.",
  NoWhatsAppNumber: "That WhatsApp account has no phone number yet.",
  NoFacebookPage: "No Facebook Page was shared. Please try again and select your Page.",
  NoInstagramAccount: "No Instagram professional account linked to a Facebook Page was found.",
  AlreadyConnectedElsewhere: "That number or page is already connected to another Torcia store.",
  NotConfigured: "Channel connections aren't configured on the server yet.",
  OAuthFailed: "Meta didn't complete the connection. Please try again.",
  SaveFailed: "Couldn't save the connection. Please try again.",
  AccountSuspended: "Your account is suspended, so channels can't be connected. Contact Torcia support.",
  ChannelsRestricted: "Connecting channels is switched off for your store. Contact Torcia support.",
  TooManyAttempts: "Too many attempts. Wait a few minutes and try again.",
}

declare global { interface Window { FB?: any; fbAsyncInit?: () => void } }

function loadFacebookSdk(appId: string): Promise<any> {
  return new Promise((resolve, reject) => {
    if (window.FB) return resolve(window.FB)
    window.fbAsyncInit = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version: "v21.0" })
      resolve(window.FB)
    }
    const s = document.createElement("script")
    s.src = "https://connect.facebook.net/en_US/sdk.js"
    s.async = true
    s.crossOrigin = "anonymous"
    s.onerror = () => reject(new Error("Couldn't load Facebook. Check your connection or ad blocker."))
    document.body.appendChild(s)
  })
}

function ChannelsInner() {
  const params = useSearchParams()
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState<Platform | null>(null)
  const [open, setOpen] = useState<Platform | null>(null)
  const [confirm, setConfirm] = useState<Platform | null>(null)
  const signup = useRef<{ code?: string; wabaId?: string; phoneNumberId?: string }>({})

  const load = useCallback(async () => {
    const res = await fetch("/api/channels", { cache: "no-store" })
    if (res.ok) setData(await res.json())
  }, [])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    const connected = params.get("connected"), err = params.get("error")
    if (connected) toast.success(`${META[connected as Platform]?.name || "Channel"} connected. New messages will appear in your inbox.`)
    else if (err) toast.error(ERRORS[err] || "Couldn't connect the channel. Please try again.")
    if (connected || err) window.history.replaceState(null, "", "/dashboard/channels")
  }, [params])

  // WhatsApp Embedded Signup reports the chosen account and number through window messages.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!/(^|\.)facebook\.com$/.test(new URL(e.origin).hostname)) return
      try {
        const msg = typeof e.data === "string" ? JSON.parse(e.data) : e.data
        if (msg?.type !== "WA_EMBEDDED_SIGNUP") return
        if (msg.event === "FINISH" || msg.event === "FINISH_ONLY_WABA") {
          signup.current.wabaId = msg.data?.waba_id
          signup.current.phoneNumberId = msg.data?.phone_number_id
          finishSignup()
        } else if (msg.event === "CANCEL") {
          setBusy(null)
        }
      } catch { /* not ours */ }
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  const finishSignup = async () => {
    const s = signup.current
    if (!s.code || !s.wabaId || !s.phoneNumberId) return // wait for both the code and the account details
    signup.current = {}
    const res = await fetch("/api/channels/whatsapp/embedded", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: s.code, wabaId: s.wabaId, phoneNumberId: s.phoneNumberId }),
    })
    const out = await res.json().catch(() => ({}))
    setBusy(null)
    if (!res.ok) return toast.error(out.error || "Couldn't connect WhatsApp.")
    toast.success(`WhatsApp connected${out.number ? `: ${out.number}` : ""}. Torcia AI is now answering.`)
    load()
  }

  const connect = async (p: Platform) => {
    if (!data) return
    setBusy(p)
    if (p === "email") {
      const res = await fetch("/api/channels", { method: "POST" })
      const out = await res.json().catch(() => ({}))
      setBusy(null)
      if (!res.ok) return toast.error(out.error || "Couldn't create the address.")
      toast.success("Your store email address is ready.")
      setOpen("email")
      return load()
    }
    const { metaAppId, waConfigId } = data.config
    if (p === "whatsapp" && metaAppId && waConfigId) {
      try {
        const FB = await loadFacebookSdk(metaAppId)
        FB.login((resp: any) => {
          const code = resp?.authResponse?.code
          if (!code) { setBusy(null); return }
          signup.current.code = code
          finishSignup()
        }, { config_id: waConfigId, response_type: "code", override_default_response_type: true, extras: { setup: {}, featureType: "", sessionInfoVersion: "3" } })
      } catch (e: any) {
        setBusy(null)
        toast.error(e?.message || "Couldn't open WhatsApp setup.")
      }
      return
    }
    window.location.href = `/api/auth/meta?type=${p}`
  }

  const disconnect = async (p: Platform) => {
    setConfirm(null)
    setBusy(p)
    const res = await fetch(`/api/channels?platform=${p}`, { method: "DELETE" })
    setBusy(null)
    if (!res.ok) return toast.error("Couldn't disconnect. Try again.")
    toast.success(`${META[p].name} disconnected.`)
    load()
  }

  if (!data) return <div className="mx-auto max-w-4xl space-y-6"><PageHeaderSkeleton /><CardGridSkeleton cards={4} cols={2} /></div>

  const order: Platform[] = ["whatsapp", "instagram", "messenger", "email"]
  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      <div>
        <h1 className="text-[28px] font-bold tracking-tight text-slate-900">Channels</h1>
        <p className="mt-1 text-[14px] text-slate-500">Connect where your customers message you. Every channel lands in one inbox, and Torcia AI answers on all of them.</p>
      </div>

      {data.restricted && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-[13px] text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{data.restricted}</span>
        </div>
      )}
      {!data.canManage && <p className="rounded-xl bg-slate-50 px-4 py-3 text-[13px] text-slate-500">Only the store owner or an admin can connect or disconnect channels.</p>}

      <div className="grid gap-4 md:grid-cols-2">
        {order.map((p) => {
          const c = data.channels.find((x) => x.platform === p)!
          const m = META[p]
          const emailUnavailable = p === "email" && !data.config.emailDomain
          return (
            <div key={p} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-50">
                  {m.icon ? <img src={m.icon} alt="" className="h-6 w-6" /> : <Mail className="h-5 w-5 text-slate-600" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15px] font-bold text-slate-900">{m.name}</h2>
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold",
                      c.status === "connected" ? "bg-emerald-50 text-emerald-700" : c.status === "reconnect" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500")}>
                      {c.status === "connected" ? "Connected" : c.status === "reconnect" ? "Reconnect needed" : "Not connected"}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[13px] text-slate-500">{c.label || m.blurb}</p>
                </div>
              </div>

              {p === "email" && c.connected && c.label && (
                <div className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[13px]">
                  <span className="truncate font-mono text-slate-700">{c.label}</span>
                  <button onClick={() => { navigator.clipboard.writeText(c.label!); toast.success("Address copied") }} className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-white" aria-label="Copy address"><Copy className="h-4 w-4" /></button>
                </div>
              )}
              {c.status === "reconnect" && <p className="mt-3 text-[12px] text-amber-700">Meta no longer accepts this connection (password changed, access removed or permission expired). Reconnect to keep receiving messages.</p>}

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {data.canManage && !data.restricted && (c.status !== "connected") && (
                  <button disabled={!!busy || emailUnavailable} onClick={() => connect(p)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-[13px] font-bold text-white hover:bg-slate-800 disabled:opacity-50">
                    {busy === p ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />}
                    {c.status === "reconnect" ? "Reconnect" : p === "email" ? "Create my address" : `Connect ${m.name}`}
                  </button>
                )}
                {data.canManage && c.connected && (
                  <button disabled={!!busy} onClick={() => setConfirm(p)} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50">
                    <Unplug className="h-4 w-4" /> Disconnect
                  </button>
                )}
                {c.status === "connected" && <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-600"><CheckCircle2 className="h-4 w-4" /> Receiving messages</span>}
                {emailUnavailable && <span className="text-[12px] text-slate-400">Coming soon</span>}
                <button onClick={() => setOpen(open === p ? null : p)} className="ml-auto inline-flex items-center gap-1 text-[12px] font-semibold text-indigo-600">
                  How to set up <ChevronDown className={cn("h-4 w-4 transition-transform", open === p && "rotate-180")} />
                </button>
              </div>
              {open === p && (
                <ol className="mt-4 list-decimal space-y-1.5 rounded-xl bg-slate-50 py-3 pl-8 pr-4 text-[13px] text-slate-600">
                  {m.guide.map((g) => <li key={g}>{g}</li>)}
                </ol>
              )}
            </div>
          )
        })}

        {[{ name: "TikTok", icon: "https://upload.wikimedia.org/wikipedia/en/a/a9/TikTok_logo.svg", blurb: "TikTok direct messages, once TikTok approves partner access." },
          { name: "Website chat", icon: null, blurb: "A chat bubble for your website, answered by Torcia AI." }].map((x) => (
          <div key={x.name} className="flex items-start gap-3 rounded-2xl border border-dashed border-slate-200 bg-white/60 p-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-50">
              {x.icon ? <img src={x.icon} alt="" className="h-6 w-6 opacity-60" /> : <Globe className="h-5 w-5 text-slate-400" />}
            </div>
            <div>
              <div className="flex items-center gap-2"><h2 className="text-[15px] font-bold text-slate-500">{x.name}</h2><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">Coming soon</span></div>
              <p className="mt-0.5 text-[13px] text-slate-400">{x.blurb}</p>
            </div>
          </div>
        ))}
      </div>

      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]" onClick={() => setConfirm(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[16px] font-bold text-slate-900">Disconnect {META[confirm].name}?</h3>
            <p className="mt-2 text-[13px] text-slate-500">New messages on {META[confirm].name} will stop reaching Torcia, and Torcia AI won't reply there. Past conversations stay in your inbox. You can reconnect any time.</p>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setConfirm(null)} className="flex-1 rounded-xl bg-slate-100 py-2.5 text-[13px] font-bold text-slate-600 hover:bg-slate-200">Cancel</button>
              <button onClick={() => disconnect(confirm)} className="flex-1 rounded-xl bg-rose-500 py-2.5 text-[13px] font-bold text-white hover:bg-rose-600">Disconnect</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function ChannelsPage() {
  return <Suspense fallback={null}><ChannelsInner /></Suspense>
}
