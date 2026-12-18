import { NextResponse } from "next/server"
import { createServerSupabaseClient } from "@/lib/supabase/server"

/** OAuth (Google), email-link and password-reset landings: swap the one-time code for a session. */
export async function GET(req: Request) {
  const url = new URL(req.url)
  const code = url.searchParams.get("code")
  const raw = url.searchParams.get("next") || "/dashboard"
  // Same-site paths only (no open redirects).
  const next = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/dashboard"
  if (code) {
    const supabase = await createServerSupabaseClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) return NextResponse.redirect(new URL(next, url.origin))
  }
  const fail = new URL("/auth/login", url.origin)
  fail.searchParams.set("error", url.searchParams.get("error_description") || "That link has expired or was already used.")
  return NextResponse.redirect(fail)
}
