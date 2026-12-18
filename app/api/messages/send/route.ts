import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"
import { sendToConversation } from "@/lib/channels/send"
import { getMerchantAccess } from "@/lib/kyc"

const Body = z.object({
  conversation_id: z.string().uuid(),
  content: z.string().trim().min(1).max(4096),
  image_url: z.string().url().startsWith("https://").max(2000).optional(),
})

export async function POST(req: NextRequest) {
  try {
    // Use the logged-in user's session so tenant RLS policies apply
    const supabase = await createServerSupabaseClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const rl = await rateLimit("send-message", user.id, 40, 60)
    if (!rl.ok) return tooManyRequests(rl.resetInSec)

    const parsed = Body.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: "Message is empty or too long." }, { status: 400 })
    }
    const { conversation_id, content, image_url } = parsed.data

    // RLS guarantees the conversation belongs to this user's store.
    const { data: conversation, error: convErr } = await supabase
      .from("conversations")
      .select("id, merchant_id")
      .eq("id", conversation_id)
      .single()

    if (convErr || !conversation) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 })
    }

    const merchantId = conversation.merchant_id
    const access = await getMerchantAccess(merchantId)
    if (!access.allowed) return NextResponse.json({ error: access.reason }, { status: 403 })

    // Sends on the conversation's own channel (WhatsApp, Messenger, Instagram or email) and records it.
    const sent = await sendToConversation({ conversationId: conversation_id, text: content, imageUrl: image_url ?? null, fromHuman: true, senderId: user.id })
    if (!sent.ok) return NextResponse.json({ error: sent.error, code: sent.code }, { status: 502 })

    const { data: msg } = await supabaseAdmin.from("messages").select("*").eq("conversation_id", conversation_id)
      .eq("sender_type", "agent").order("created_at", { ascending: false }).limit(1).maybeSingle()

    return NextResponse.json({ success: true, message: msg })
  } catch (error: any) {
    console.error("Send message error:", error?.message)
    return NextResponse.json({ error: "Something went wrong sending your message." }, { status: 500 })
  }
}
