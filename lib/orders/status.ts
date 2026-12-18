// Single source of truth for the order lifecycle. Used by the dashboard, the status API,
// the WhatsApp webhook and the background workers so they never disagree.
import { formatMoney } from "../locale"

export type OrderStatus =
  | "pending_payment"
  | "paid"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "expired"
  | "refunded"

export const ORDER_STATUSES: OrderStatus[] = [
  "pending_payment", "paid", "processing", "shipped", "delivered", "cancelled", "expired", "refunded",
]

/** The happy path, in order. */
export const FULFILMENT_FLOW: OrderStatus[] = ["pending_payment", "paid", "processing", "shipped", "delivered"]

/** Which status each status may move to. Anything else is rejected by the API. */
export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ["paid", "cancelled", "expired"],
  paid: ["processing", "shipped", "cancelled", "refunded"],
  processing: ["shipped", "cancelled", "refunded"],
  shipped: ["delivered", "refunded"],
  delivered: ["refunded"],
  cancelled: [],
  expired: ["pending_payment"],
  refunded: [],
}

export const STATUS_META: Record<OrderStatus, { label: string; short: string; tone: "amber" | "emerald" | "indigo" | "sky" | "slate" | "rose" | "violet" }> = {
  pending_payment: { label: "Awaiting payment", short: "Unpaid", tone: "amber" },
  paid: { label: "Paid", short: "Paid", tone: "emerald" },
  processing: { label: "Packing", short: "Packing", tone: "indigo" },
  shipped: { label: "Out for delivery", short: "Shipped", tone: "sky" },
  delivered: { label: "Delivered", short: "Delivered", tone: "violet" },
  cancelled: { label: "Cancelled", short: "Cancelled", tone: "slate" },
  expired: { label: "Payment expired", short: "Expired", tone: "rose" },
  refunded: { label: "Refunded", short: "Refunded", tone: "slate" },
}

/** Label for the primary button that moves an order forward. */
export const NEXT_ACTION_LABEL: Partial<Record<OrderStatus, string>> = {
  pending_payment: "Confirm payment received",
  paid: "Start packing",
  processing: "Mark as shipped",
  shipped: "Mark as delivered",
}

export function normalizeOrderStatus(status: string | null | undefined): OrderStatus {
  if (!status) return "pending_payment"
  if (status === "pending" || status === "new") return "pending_payment"
  if (status === "confirmed") return "paid"
  return (ORDER_STATUSES as string[]).includes(status) ? (status as OrderStatus) : "pending_payment"
}

export function nextFulfilmentStatus(status: OrderStatus): OrderStatus | null {
  const i = FULFILMENT_FLOW.indexOf(status)
  return i >= 0 && i < FULFILMENT_FLOW.length - 1 ? FULFILMENT_FLOW[i + 1] : null
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false
}

export const shortOrderId = (id: string) => id.substring(0, 8).toUpperCase()

/** Customer-facing message sent on the order's channel when an order changes status. */
export function customerMessageFor(
  status: OrderStatus,
  o: { id: string; customer_name?: string | null; amount?: number | string | null; currency?: string | null; courier_name?: string | null; tracking_number?: string | null; cancel_reason?: string | null },
  storeName = "our store",
): string | null {
  const ref = `#${shortOrderId(o.id)}`
  const name = o.customer_name?.trim() ? ` ${o.customer_name.trim().split(" ")[0]}` : ""
  const amount = o.amount ? formatMoney(o.amount, o.currency || "NPR") : ""
  switch (status) {
    case "paid":
      return `Namaste${name}! ✅ We've received your payment${amount ? ` of ${amount}` : ""} for order ${ref}. We'll start preparing it right away.`
    case "processing":
      return `Hi${name}, your order ${ref} is now being packed 📦. We'll message you as soon as it's on the way.`
    case "shipped": {
      const courier = o.courier_name ? ` with ${o.courier_name}` : ""
      const tracking = o.tracking_number ? `\nTracking number: ${o.tracking_number}` : ""
      return `Good news${name}! 🚚 Your order ${ref} has been shipped${courier}.${tracking}\nPlease keep your phone reachable for the delivery.`
    }
    case "delivered":
      return `Your order ${ref} has been delivered 🎉. Thank you for shopping with ${storeName}! If anything isn't right, just reply here and we'll help.`
    case "cancelled":
      return `Your order ${ref} has been cancelled${o.cancel_reason ? `: ${o.cancel_reason}` : "."} If you've already paid, we'll contact you about your refund.`
    case "refunded":
      return `We've processed a refund${amount ? ` of ${amount}` : ""} for order ${ref}. It may take a few working days to reach your account.`
    case "expired":
      return `The payment QR for order ${ref} has expired. Reply here if you'd like a new one.`
    default:
      return null
  }
}

/** Timestamp column to set when an order enters a status. */
export const STATUS_TIMESTAMP: Partial<Record<OrderStatus, string>> = {
  paid: "paid_at",
  processing: "processing_at",
  shipped: "shipped_at",
  delivered: "delivered_at",
  cancelled: "cancelled_at",
}
