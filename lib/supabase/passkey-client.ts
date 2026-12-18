"use client"

// Browser Supabase client with the (experimental) passkey API switched on.
// Only used when the project has passkeys enabled (see lib/auth-settings.ts).
import { createBrowserClient } from "@supabase/ssr"

export function createPasskeyClient() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    isSingleton: false,
    auth: { experimental: { passkey: true } },
  })
}
