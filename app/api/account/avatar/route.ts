import { NextResponse } from "next/server"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { rateLimit, tooManyRequests } from "@/lib/security/rate-limit"

const MAX_BYTES = 2 * 1024 * 1024
const BUCKET = "product-images" // public bucket; photos live under avatars/<user id>/

/** Detects the image type from the file's first bytes, not from the name or the browser's claim. */
function sniff(b: Uint8Array): { ext: string; type: string } | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: "png", type: "image/png" }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", type: "image/jpeg" }
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return { ext: "webp", type: "image/webp" }
  return null
}

async function signedInUser() {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

async function removeOld(userId: string) {
  const { data } = await supabaseAdmin.storage.from(BUCKET).list(`avatars/${userId}`)
  if (data?.length) await supabaseAdmin.storage.from(BUCKET).remove(data.map((f) => `avatars/${userId}/${f.name}`))
}

/** Uploads a new profile photo (PNG, JPG or WebP, up to 2 MB) and saves it on the login. */
export async function POST(req: Request) {
  const user = await signedInUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const rl = await rateLimit("avatar", user.id, 10, 3600)
  if (!rl.ok) return tooManyRequests(rl.resetInSec)

  const form = await req.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a photo." }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Use a photo under 2 MB." }, { status: 400 })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const kind = sniff(bytes)
  if (!kind) return NextResponse.json({ error: "Use a PNG, JPG or WebP photo." }, { status: 400 })

  await removeOld(user.id)
  const path = `avatars/${user.id}/${Date.now()}.${kind.ext}`
  const { error } = await supabaseAdmin.storage.from(BUCKET).upload(path, bytes, { contentType: kind.type, cacheControl: "31536000", upsert: false })
  if (error) return NextResponse.json({ error: "Couldn't upload the photo. Try again." }, { status: 500 })
  const url = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl

  const { error: saveError } = await supabaseAdmin.auth.admin.updateUserById(user.id, { user_metadata: { ...user.user_metadata, avatar_url: url } })
  if (saveError) return NextResponse.json({ error: "Couldn't save the photo. Try again." }, { status: 500 })
  return NextResponse.json({ url })
}

/** Removes the profile photo. */
export async function DELETE() {
  const user = await signedInUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  await removeOld(user.id)
  const meta = { ...user.user_metadata }
  delete meta.avatar_url
  await supabaseAdmin.auth.admin.updateUserById(user.id, { user_metadata: { ...meta, avatar_url: null } })
  return NextResponse.json({ ok: true })
}
