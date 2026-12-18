// Chat media (customer photos, receipts…) lives in a private storage bucket, never inside the
// messages table. Messages keep a small reference ("storage:chat-media/<path>"); the dashboard
// exchanges references for links that expire after a few minutes.
import crypto from "crypto"
import { supabaseAdmin } from "./supabase/admin" // relative: the workers use this module too

export const CHAT_MEDIA_BUCKET = "chat-media"
const REF_PREFIX = `storage:${CHAT_MEDIA_BUCKET}/`
const EXT: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif",
  "application/pdf": "pdf", "audio/ogg": "ogg", "audio/mpeg": "mp3", "video/mp4": "mp4",
}

let ready = false
async function ensureBucket() {
  if (ready) return
  const { data } = await supabaseAdmin.storage.getBucket(CHAT_MEDIA_BUCKET)
  if (!data) {
    await supabaseAdmin.storage.createBucket(CHAT_MEDIA_BUCKET, { public: false, fileSizeLimit: 16 * 1024 * 1024, allowedMimeTypes: Object.keys(EXT) })
  }
  ready = true
}

export const isMediaRef = (v: unknown): v is string => typeof v === "string" && v.startsWith(REF_PREFIX)

/** Stores bytes under the merchant's folder and returns the reference to keep on the message. */
export async function storeChatMedia(merchantId: string, bytes: Buffer, mime: string): Promise<string | null> {
  const ext = EXT[mime]
  if (!ext || bytes.length === 0 || bytes.length > 16 * 1024 * 1024) return null
  try {
    await ensureBucket()
    const path = `${merchantId}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`
    const { error } = await supabaseAdmin.storage.from(CHAT_MEDIA_BUCKET).upload(path, bytes, { contentType: mime, upsert: false })
    return error ? null : REF_PREFIX + path
  } catch {
    return null
  }
}

/** Signed links for references that belong to this merchant (others are silently dropped). */
export async function signMediaRefs(merchantId: string, refs: string[], ttlSeconds = 600): Promise<Record<string, string>> {
  const paths = Array.from(new Set(refs.filter(isMediaRef).map((r) => r.slice(REF_PREFIX.length))))
    .filter((p) => p.startsWith(`${merchantId}/`) && !p.includes(".."))
    .slice(0, 100)
  if (!paths.length) return {}
  const { data } = await supabaseAdmin.storage.from(CHAT_MEDIA_BUCKET).createSignedUrls(paths, ttlSeconds)
  const out: Record<string, string> = {}
  for (const row of data || []) if (row.path && row.signedUrl) out[REF_PREFIX + row.path] = row.signedUrl
  return out
}
