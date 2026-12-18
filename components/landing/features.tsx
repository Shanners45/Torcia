import { Bot, Check, QrCode, Inbox, Megaphone, Users, PackageCheck, Clock, Truck } from "lucide-react"
import { cn } from "@/lib/utils"
import { Reveal, WordReveal } from "./reveal"

type Feature = { title: string; description: string; icon: React.ElementType; tint: string; span?: "wide" | "full"; tags?: string[] }

// Bento layout on large screens: row 1 = wide AI card + 2, row 2 = 4, row 3 = one full-width delivery card.
const features: Feature[] = [
  { title: "AI that sells like your best staff", description: "Torcia AI answers questions from your products and store policies only, in the customer's own language, and never invents prices.", icon: Bot, tint: "from-indigo-50 to-white", span: "wide", tags: ["Your products & policies", "Customer's own language", "Never invents prices"] },
  { title: "One inbox, every channel", description: "WhatsApp, Instagram and Messenger in one place, with email and TikTok on the way. Assign chats, use quick replies and never lose a message.", icon: Inbox, tint: "from-sky-50 to-white" },
  { title: "Orders taken in the chat", description: "The AI collects name, phone and address, confirms the total and sends a payment QR for the exact amount. The order appears on your dashboard.", icon: PackageCheck, tint: "from-pink-50 to-white" },
  { title: "Automatic payment verification", description: "Customers pay by QR right in the chat. Every payment is verified automatically in real time and the order is marked paid the moment it clears.", icon: QrCode, tint: "from-emerald-50 to-white" },
  { title: "A person when it matters", description: "Complaints, refunds or anything unusual go straight to your team, with the full conversation and the order beside it.", icon: Users, tint: "from-amber-50 to-white" },
  { title: "Broadcasts that bring customers back", description: "Send approved WhatsApp campaigns to past buyers or recent visitors. Customers who reply STOP are removed automatically.", icon: Megaphone, tint: "from-violet-50 to-white" },
  { title: "Works while you're closed", description: "Set your hours, an away message and when the AI should hand over. Unpaid orders get one friendly reminder.", icon: Clock, tint: "from-slate-100 to-white" },
  { title: "From chat to doorstep", description: "Once an order is placed it's ready to dispatch. Your delivery rider takes it right to the customer's doorstep, and the customer gets order and delivery updates in the same chat.", icon: Truck, tint: "from-amber-50 via-white to-emerald-50", span: "full", tags: ["Order ready to dispatch", "Doorstep delivery", "Delivery updates in chat", "Cash on delivery"] },
]

export function Features() {
  return (
    <section id="features" className="relative overflow-hidden bg-white py-20 sm:py-24">
      <div className="relative z-10 mx-auto max-w-6xl px-4">
        <div className="mx-auto mb-10 max-w-3xl text-center sm:mb-12">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-widest text-indigo-600">Features</h2>
          <WordReveal text="Everything from first message to paid order." className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl" />
          <p className="mt-4 text-base font-light text-slate-500 sm:text-lg">For shops, digital sellers, service businesses and hotels.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f, n) => {
            const long = f.span === "wide" || f.span === "full"
            return (
              <Reveal key={f.title} spotlight delay={(n % 4) * 70}
                className={cn("group relative overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-b p-5 transition duration-300 hover:-translate-y-1 hover:border-indigo-200 hover:shadow-xl hover:shadow-indigo-900/5 sm:p-6",
                  f.tint, f.span === "wide" && "sm:col-span-2", f.span === "full" && "sm:col-span-2 lg:col-span-4 bg-gradient-to-r")}>
                <div className={cn(long && "sm:flex sm:items-start sm:gap-5", f.span === "full" && "lg:items-center")}>
                  <span className={cn("flex shrink-0 items-center justify-center rounded-2xl bg-white text-[#6366F1] shadow-sm ring-1 ring-slate-200 transition group-hover:rotate-3 group-hover:scale-110", long ? "h-14 w-14" : "h-11 w-11")}>
                    <f.icon className={long ? "h-6 w-6" : "h-5 w-5"} />
                  </span>
                  <div className={cn("min-w-0 flex-1", long ? "mt-5 sm:mt-0" : "mt-5")}>
                    <h4 className={cn("font-semibold text-slate-900", long ? "text-[20px]" : "text-[17px]")}>{f.title}</h4>
                    <p className={cn("mt-2 leading-relaxed text-slate-500", long ? "max-w-2xl text-[15px]" : "text-[14px]")}>{f.description}</p>
                  </div>
                  {f.tags && (
                    <div className={cn("mt-5 flex flex-wrap gap-2", f.span === "full" ? "lg:mt-0 lg:max-w-sm lg:justify-end" : "sm:hidden")}>
                      {f.tags.map((t) => <span key={t} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-700 ring-1 ring-slate-200"><Check className="h-3.5 w-3.5 text-emerald-500" />{t}</span>)}
                    </div>
                  )}
                </div>
                {f.span === "wide" && f.tags && (
                  <div className="mt-5 hidden flex-wrap gap-2 sm:flex sm:pl-[76px]">
                    {f.tags.map((t) => <span key={t} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-700 ring-1 ring-slate-200"><Check className="h-3.5 w-3.5 text-emerald-500" />{t}</span>)}
                  </div>
                )}
              </Reveal>
            )
          })}
        </div>
      </div>
    </section>
  )
}
