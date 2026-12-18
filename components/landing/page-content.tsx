"use client"

// Extra content for the marketing pages. Lives in a client file because the sections take icon components as props.
import { BadgeCheck, Bot, BookOpen, Truck, CalendarCheck, CreditCard, FileText, Gift, GraduationCap, Hotel, Languages, Link2, Lock, Megaphone, MessageSquare, QrCode, Scissors, Send, Shirt, ShieldCheck, Smartphone, Store, Target, UserCheck, Users, UtensilsCrossed } from "lucide-react"
import { BeforeAfterBlock, CardGridBlock, CtaBlock, FaqBlock, JourneyBlock, StepsBlock } from "./content-blocks"

const INDUSTRIES = [
  { icon: Shirt, title: "Fashion & clothing", desc: "Sizes, colours and stock answered instantly. Orders taken with the address, paid by QR or cash on delivery.", color: "text-pink-600", bg: "from-pink-50" },
  { icon: Smartphone, title: "Electronics & gadgets", desc: "Specs, warranty and availability from your catalog, so customers stop waiting for a reply to buy.", color: "text-blue-600", bg: "from-blue-50" },
  { icon: Gift, title: "Gift cards & top-ups", desc: "Game credits and vouchers sold in the chat and delivered as soon as the payment is verified.", color: "text-purple-600", bg: "from-purple-50" },
  { icon: UtensilsCrossed, title: "Food & bakeries", desc: "Menus, custom cake orders and delivery times handled for you, even during the dinner rush.", color: "text-amber-600", bg: "from-amber-50" },
  { icon: Hotel, title: "Hotels & homestays", desc: "Room questions, check-in times and booking requests answered day and night, in the guest's language.", color: "text-emerald-600", bg: "from-emerald-50" },
  { icon: GraduationCap, title: "Consultancies & classes", desc: "Course details, fees and appointment booking, with a hand-over to your team for anything personal.", color: "text-indigo-600", bg: "from-indigo-50" },
]

export function InboxExtras() {
  return (
    <>
      <CardGridBlock eyebrow="Built for teams" title="One inbox, the whole team" cols={4} items={[
        { icon: Users, title: "Assign chats", desc: "Route conversations to the right person, so nothing is answered twice.", color: "text-purple-600", bg: "from-purple-50" },
        { icon: UserCheck, title: "Roles & access", desc: "Owners, admins and agents each see only what they need.", color: "text-blue-600", bg: "from-blue-50" },
        { icon: MessageSquare, title: "AI hand-over", desc: "When the AI isn't sure, it passes the chat to a person, with full context.", color: "text-amber-600", bg: "from-amber-50" },
        { icon: Languages, title: "Any language", desc: "English, Nepali, Romanized Nepali and Hindi, answered the way customers write.", color: "text-emerald-600", bg: "from-emerald-50" },
      ]} />
      <FaqBlock items={[
        { q: "Which channels can I connect?", a: "WhatsApp Business, Instagram Direct, Facebook Messenger and email. All of them land in the same inbox with the customer's history." },
        { q: "Do I need the WhatsApp Business API?", a: "Torcia connects your WhatsApp Business number through Meta's official platform, and walks you through it during setup." },
        { q: "Can I reply myself instead of the AI?", a: "Yes. Turn the AI off per chat or for the whole store, or just type a reply. The AI steps back when you do." },
        { q: "Can my team share the inbox?", a: "Yes. Invite teammates, give them a role and assign chats to them. Plans differ in how many teammates you can add." },
      ]} />
    </>
  )
}

export function PaymentExtras() {
  return (
    <>
      <StepsBlock eyebrow="How it works" title="From “I'll take it” to paid, in the chat" sub="No payment links to copy and no manual checking. Then it's off to the customer's doorstep."
        color="text-emerald-600" bg="bg-emerald-50"
        steps={[
          { icon: MessageSquare, t: "Customer orders", d: "Torcia AI confirms the item, size and address inside the conversation." },
          { icon: QrCode, t: "QR sent", d: "A QR for the exact amount is sent in the chat, ready to scan with any banking app." },
          { icon: BadgeCheck, t: "Verified instantly", d: "The payment is verified automatically in real time and the order is marked paid." },
          { icon: Truck, t: "Out for delivery", d: "An invoice goes to the customer and your rider delivers the order to their doorstep." },
        ]} />
      <CardGridBlock eyebrow="Safe by design" title="Payments you can trust" items={[
        { icon: ShieldCheck, title: "Automatic verification", desc: "Every payment is verified in real time before an order is marked paid, so there's nothing to check by hand.", color: "text-emerald-600", bg: "from-emerald-50" },
        { icon: CreditCard, title: "Money goes to you", desc: "Customers pay straight into your own account. Torcia never holds your money.", color: "text-blue-600", bg: "from-blue-50" },
        { icon: Lock, title: "Private by default", desc: "Your payment settings are encrypted and only owners and admins can change them.", color: "text-purple-600", bg: "from-purple-50" },
      ]} />
      <FaqBlock items={[
        { q: "Which payment methods are supported?", a: "Bank QR that works with any banking or wallet app, plus cash on delivery if you allow it. Every store can use a static QR; dynamic QR for the exact amount needs a verified business." },
        { q: "Does Torcia take a cut of my sales?", a: "Static QR payments are free. Dynamic QR has a small per-payment fee that depends on your plan, shown on the pricing page." },
        { q: "How are payments verified?", a: "Automatically. Each payment is matched to its order in real time, and the order is marked paid as soon as the payment clears." },
        { q: "What happens after payment?", a: "The customer gets an invoice and the order is ready to dispatch. Your rider delivers it to the customer's doorstep, and delivery updates go out in the same chat." },
        { q: "When do I receive the money?", a: "Customers pay directly into your own account, so the money is yours as soon as the payment settles. Torcia never holds it." },
      ]} />
      <CtaBlock title="Get paid in the chat" sub="Set up payments in minutes and let verification run on its own." />
    </>
  )
}

export function BroadcastExtras() {
  return (
    <>
      <StepsBlock eyebrow="How it works" title="Send offers people actually open" color="text-purple-600" bg="bg-purple-50"
        steps={[
          { icon: Target, t: "Pick an audience", d: "Choose customers by channel, past orders or tags, from contacts you already chat with." },
          { icon: Megaphone, t: "Write the message", d: "Add text, an image and a gift code. Preview it exactly as customers will see it." },
          { icon: Send, t: "Send or schedule", d: "Send now or pick a time. Replies come back into your inbox, where the AI can answer them." },
        ]} />
      <FaqBlock items={[
        { q: "Who can I send broadcasts to?", a: "Customers who have messaged your business. WhatsApp broadcasts follow Meta's rules for approved message templates outside the 24-hour window." },
        { q: "Can customers reply to a broadcast?", a: "Yes. Replies land in your inbox like any other chat, and Torcia AI can answer questions and take orders straight away." },
        { q: "Can I add a discount?", a: "Create gift codes in Torcia and include them in the message. You can see which codes were used." },
      ]} />
      <CtaBlock title="Bring customers back" sub="Turn past chats into repeat orders with a single message." />
    </>
  )
}

export function AIExtras() {
  return (
    <>
      <CardGridBlock eyebrow="Who it's for" title="Made for businesses that sell in the DMs" sub="If customers message you before they buy, Torcia AI can answer them." items={INDUSTRIES} />
      <CardGridBlock eyebrow="You stay in control" title="An assistant that knows its limits" items={[
        { icon: BookOpen, title: "Answers from your data", desc: "Prices, stock and policies come from your store. It doesn't make up products or discounts.", color: "text-indigo-600", bg: "from-indigo-50" },
        { icon: Users, title: "Hands over when unsure", desc: "Complaints, special requests or anything unusual go to your team with the full conversation.", color: "text-amber-600", bg: "from-amber-50" },
        { icon: CalendarCheck, title: "Your rules, your tone", desc: "Set how it greets customers, what it can offer and when it should stay quiet.", color: "text-emerald-600", bg: "from-emerald-50" },
      ]} />
      <CtaBlock title="Let Torcia AI take the next chat" sub="Free forever on Starter. Connect a channel and watch it answer." />
    </>
  )
}

export function HelpFaq() {
  return (
    <FaqBlock title="Popular questions" items={[
      { q: "How do I connect WhatsApp?", a: "Go to Channels in your dashboard and choose WhatsApp. You'll sign in with Facebook and pick your business number. It takes about two minutes." },
      { q: "Why isn't the AI replying?", a: "Check that the AI is switched on in Torcia AI settings and that the channel shows Connected. Chats you've taken over yourself stay with you until you hand them back." },
      { q: "How do I add products?", a: "Open Products and add each item with a price, sizes and stock. Torcia AI uses this list to answer customers, so keep stock up to date." },
      { q: "How do I change my plan?", a: "Open Billing in the dashboard. Upgrades start right away; downgrades apply at the end of the current period." },
      { q: "How do I turn on two-factor sign-in?", a: "Open your profile, then Security, and set up an authenticator app. You'll enter a 6-digit code each time you sign in." },
      { q: "How do I close my account?", a: "Open your profile and choose Request deletion under Security. We confirm everything that will be deleted in a support ticket before anything is removed." },
    ]} />
  )
}

/* ── Homepage ─────────────────────────────────────────────────────────────────────── */

export function HomeBeforeAfter() {
  return <div className="bg-white pt-16 sm:pt-24"><BeforeAfterBlock /></div>
}

export function HomeHowItWorks() {
  return (
    <div id="how-it-works" className="bg-white pt-8">
      <JourneyBlock />
      <StepsBlock eyebrow="Setup" title="Live in about five minutes" sub="No developer, no website. If you can use WhatsApp, you can set up Torcia."
        steps={[
          { icon: Store, t: "Create your store", d: "Sign up free and add your business details, delivery areas and policies." },
          { icon: Link2, t: "Connect channels", d: "Link WhatsApp, Instagram and Messenger in one click each." },
          { icon: BookOpen, t: "Add products", d: "Add products with prices, sizes and stock. Torcia AI learns from them." },
          { icon: Bot, t: "Switch on the AI", d: "Torcia starts answering. You watch and take over whenever you like." },
        ]} />
    </div>
  )
}

export function HomeFaq() {
  return (
    <div id="faq" className="bg-white pt-16 sm:pt-24">
      <FaqBlock items={[
        { q: "Is there really a free plan?", a: "Yes. The Starter plan is free forever and needs no card. Upgrade only when you need more chats, teammates or features." },
        { q: "Which channels does Torcia work with?", a: "WhatsApp, Instagram and Messenger today, all in one inbox, with email and TikTok on the way." },
        { q: "Will the AI make up prices or offers?", a: "No. Torcia AI answers only from your products and store policies. If it isn't sure, it hands the chat to your team." },
        { q: "How does Torcia know a customer has paid?", a: "It sends a QR for the exact amount and verifies the payment automatically, then marks the order paid." },
        { q: "Do you handle delivery?", a: "Once an order is placed it's ready to dispatch. Your delivery rider takes it to the customer's doorstep, and the customer gets updates in the chat. Cash on delivery works too." },
        { q: "Can I reply to customers myself?", a: "Any time. Type a reply or turn the AI off for a chat, and Torcia steps back." },
        { q: "How long does setup take?", a: "About five minutes: create your store, connect a channel, add your products and switch the AI on." },
      ]} />
    </div>
  )
}
