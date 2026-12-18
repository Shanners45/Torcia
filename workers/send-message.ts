// Order/payment messages from the workers. Replies in the order's conversation on its own channel
// (WhatsApp, Messenger, Instagram or email); relative imports only (tsx, no path aliases).
import { sendOrderUpdate } from '../lib/channels/send';

export function sendOrderMessage(merchantId: string, customerPhone: string, conversationId: string | null, text: string): Promise<boolean> {
  return sendOrderUpdate(merchantId, customerPhone || null, conversationId, text);
}
