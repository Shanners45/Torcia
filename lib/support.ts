// Merchant ↔ Torcia support desk: shared labels and validation.
import { z } from "zod"

export const SUPPORT_CATEGORIES = {
  billing: "Billing & plan",
  payments: "Payments & QR",
  channels: "Channels (WhatsApp, Instagram…)",
  ai: "Torcia AI",
  account: "Account & verification",
  bug: "Something isn't working",
  other: "Other",
} as const
export type SupportCategory = keyof typeof SUPPORT_CATEGORIES

export const SUPPORT_STATUS = {
  open: { label: "Waiting on Torcia", cls: "bg-indigo-50 text-indigo-700" },
  waiting_on_merchant: { label: "Waiting on you", cls: "bg-amber-50 text-amber-700" },
  resolved: { label: "Resolved", cls: "bg-emerald-50 text-emerald-700" },
  closed: { label: "Closed", cls: "bg-slate-100 text-slate-500" },
} as const
export type SupportStatus = keyof typeof SUPPORT_STATUS

export const NewTicket = z.object({
  subject: z.string().trim().min(3, "Add a short subject").max(160),
  category: z.enum(Object.keys(SUPPORT_CATEGORIES) as [SupportCategory, ...SupportCategory[]]).default("other"),
  body: z.string().trim().min(10, "Describe the issue (10+ characters)").max(5000),
})

export const Reply = z.object({
  body: z.string().trim().min(1).max(5000).optional(),
  status: z.enum(["open", "waiting_on_merchant", "resolved", "closed"]).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
}).refine((v) => v.body || v.status || v.priority, "Nothing to update")

/** The support tables arrive with migration 20261210120000; until then explain instead of erroring. */
export const isMissingTable = (e: { code?: string } | null | undefined) => e?.code === "42P01" || e?.code === "PGRST205"
export const NOT_READY = "Support isn't switched on yet. Email support@torcia.tech in the meantime."
