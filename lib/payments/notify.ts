import { notifyConversation } from "@/lib/whatsapp"

/** App-side customer notifier for settleOrderPayment (sends on WhatsApp and records it in the inbox). */
export const notifyCustomer = async (merchantId: string, phone: string, conversationId: string | null, text: string) =>
  (await notifyConversation({ merchantId, conversationId, phone, text })).ok
