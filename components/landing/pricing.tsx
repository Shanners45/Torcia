import Link from "next/link"
import { Check } from "lucide-react"
import { supabaseAdmin } from "@/lib/supabase/admin"

// Plans come straight from the database, so the storefront always matches what Billing charges.
type Tier = {
  id: string; name: string; display_name: string; price_npr: number; features: unknown
  max_ai_replies: number; max_auto_orders: number; max_products: number; max_channels: number; max_team_members: number; vision_ai_enabled: boolean
}

const BLURB: Record<string, string> = {
  starter: "Try Torcia with one channel and a small catalog.",
  plus: "For growing businesses that want everything automated.",
  pro: "For high-volume sellers and multi-branch teams.",
}
const num = (n: number, unit: string) => (n === -1 ? `Unlimited ${unit}` : `${n.toLocaleString("en-IN")} ${unit}`)

export async function Pricing() {
  const { data } = await supabaseAdmin
    .from("subscription_tiers")
    .select("id, name, display_name, price_npr, features, max_ai_replies, max_auto_orders, max_products, max_channels, max_team_members, vision_ai_enabled")
    .order("price_npr")
  const tiers = (data || []) as Tier[]
  const featured = tiers.length >= 2 ? tiers[1].id : null

  return (
    <section id="pricing" className="relative bg-slate-50 py-20 sm:py-24">
      <div className="relative z-10 mx-auto max-w-6xl px-4">
        <div className="mx-auto mb-12 max-w-3xl text-center sm:mb-16">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-widest text-indigo-600">Pricing</h2>
          <h3 className="mb-6 text-[32px] font-extrabold leading-tight tracking-tight text-slate-900 sm:text-5xl">Start free. Pay monthly. Cancel anytime.</h3>
          <p className="text-base font-light text-slate-500 sm:text-lg">No setup fees and no yearly lock-in. Save up to 15% when you pay for several months at once.</p>
        </div>

        <div className="mx-auto grid max-w-md items-center gap-8 lg:max-w-5xl lg:grid-cols-3">
          {tiers.map((t) => {
            const hi = t.id === featured
            const extras = Array.isArray(t.features)
              ? (t.features as unknown[]).filter((x): x is string => typeof x === "string" && !/(AI replies|channel|auto (QR|orders)|vision ai|products|team)/i.test(x))
              : []
            const lines = [
              num(t.max_ai_replies, "AI replies / month"),
              num(t.max_auto_orders, "AI orders / month"),
              num(t.max_channels, t.max_channels === 1 ? "channel" : "channels"),
              num(t.max_products, "products"),
              t.max_team_members === 0 ? "Owner only" : num(t.max_team_members, t.max_team_members === 1 ? "team member" : "team members"),
              ...(t.vision_ai_enabled ? ["Vision AI: understands product photos"] : []),
              ...extras,
            ]
            return (
              <div key={t.id} className={`relative rounded-3xl p-6 sm:p-8 transition-all duration-300 hover:-translate-y-1 ${hi ? "z-10 lg:scale-105 bg-slate-900 text-white shadow-2xl ring-4 ring-indigo-500/30" : "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200"}`}>
                {hi && <div className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-500 px-4 py-1 text-xs font-bold uppercase tracking-widest text-white shadow-sm">Most popular</div>}
                <h4 className={`mb-2 text-xl font-bold ${hi ? "text-white" : "text-slate-900"}`}>{t.display_name}</h4>
                <p className={`mb-6 text-sm ${hi ? "text-slate-300" : "text-slate-500"}`}>{BLURB[t.name] || ""}</p>
                <div className="mb-8 flex items-baseline gap-1">
                  <span className={`text-4xl font-extrabold tracking-tight ${hi ? "text-white" : "text-slate-900"}`}>{t.price_npr > 0 ? `Rs. ${Number(t.price_npr).toLocaleString("en-IN")}` : "Free"}</span>
                  {t.price_npr > 0 && <span className={`text-sm font-medium ${hi ? "text-slate-400" : "text-slate-500"}`}>/ month</span>}
                </div>
                <ul className="mb-8 space-y-4">
                  {lines.map((f) => (
                    <li key={f} className="flex items-start gap-3">
                      <Check className={`h-5 w-5 flex-shrink-0 ${hi ? "text-indigo-400" : "text-indigo-600"}`} />
                      <span className={`text-sm ${hi ? "text-slate-200" : "text-slate-600"}`}>{f}</span>
                    </li>
                  ))}
                </ul>
                <Link href="/auth/signup" className={`block w-full rounded-full py-3.5 text-center text-sm font-bold transition-all duration-300 ${hi ? "bg-indigo-500 text-white shadow-[0_8px_20px_-6px_rgba(99,102,241,0.5)] hover:bg-indigo-400" : "bg-slate-100 text-slate-900 hover:bg-slate-200"}`}>
                  {t.price_npr > 0 ? `Start with ${t.display_name}` : "Start free"}
                </Link>
              </div>
            )
          })}
        </div>
        <p className="mt-10 text-center text-xs text-slate-400">Prices in Nepali rupees. International pricing is coming soon.</p>
      </div>
    </section>
  )
}
