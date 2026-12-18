import Link from "next/link"

const COLUMNS = [
  { title: "Product", links: [
    { label: "Features", href: "/#features" }, { label: "Pricing", href: "/#pricing" },
    { label: "Unified inbox", href: "/omnichannel-inbox" }, { label: "Payments", href: "/automated-payment" }, { label: "Broadcasts", href: "/broadcast-marketing" },
  ] },
  { title: "Company", links: [
    { label: "Help center", href: "/help" }, { label: "Report a merchant", href: "/report-merchant" }, { label: "Start free", href: "/auth/signup" },
  ] },
  { title: "Legal", links: [{ label: "Privacy policy", href: "/privacy" }, { label: "Terms of service", href: "/terms" }] },
]

export function Footer() {
  return (
    <footer className="mt-auto border-t border-slate-200 bg-white py-10">
      <div className="mx-auto max-w-6xl px-4">
        <div className="mb-8 grid grid-cols-2 gap-8 md:grid-cols-5">
          <div className="col-span-2">
            <Link href="/" className="-ml-2 mb-4 flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/torcia-full.png" alt="Torcia" className="h-8 w-auto object-contain" />
            </Link>
            <p className="max-w-xs text-sm leading-relaxed text-slate-500">
              The AI inbox that answers customers, takes orders and confirms payments on every channel, so you can run the business instead of the chats.
            </p>
          </div>
          {COLUMNS.map((c) => (
            <div key={c.title}>
              <h4 className="mb-4 font-semibold text-slate-900">{c.title}</h4>
              <ul className="space-y-3">
                {c.links.map((l) => <li key={l.href}><Link href={l.href} className="text-sm text-slate-500 transition-colors hover:text-indigo-600">{l.label}</Link></li>)}
              </ul>
            </div>
          ))}
        </div>
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-8 md:flex-row">
          <p className="text-sm text-slate-400">© {new Date().getFullYear()} Torcia. All rights reserved.</p>
          <p className="text-sm text-slate-400">Made for businesses that sell in the DMs.</p>
        </div>
      </div>
    </footer>
  )
}
