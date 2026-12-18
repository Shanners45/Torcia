"use client"

// Which sign-in options this Supabase project has switched on (Google, passkeys…), read from the
// public auth settings endpoint. Buttons for options that are off are hidden or shown as "not available".
import { useEffect, useState } from "react"

export type AuthSettings = { google: boolean; passkeys: boolean; signupDisabled: boolean }
let cache: Promise<AuthSettings> | null = null

export function loadAuthSettings(): Promise<AuthSettings> {
  if (!cache) {
    cache = fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! } })
      .then((r) => r.json())
      .then((j) => ({ google: !!j?.external?.google, passkeys: !!j?.passkeys_enabled, signupDisabled: !!j?.disable_signup }))
      .catch(() => ({ google: false, passkeys: false, signupDisabled: false }))
  }
  return cache
}

export function useAuthSettings() {
  const [s, setS] = useState<AuthSettings | null>(null)
  useEffect(() => { loadAuthSettings().then(setS) }, [])
  return s
}
