// Envelope for secrets stored in the database (channel access tokens and similar).
// Sealed values are AES-256-GCM encrypted with ENCRYPTION_KEY and tagged "enc:v1:" so plaintext
// written by older code is still readable and gets re-sealed on its next write.
// Relative imports only: the BullMQ workers use this too.
import { decrypt, encrypt } from "./crypto"

const PREFIX = "enc:v1:"

export const isSealed = (v: unknown): v is string => typeof v === "string" && v.startsWith(PREFIX)

export function sealSecret(plain: string): string {
  if (!plain || isSealed(plain)) return plain
  return PREFIX + encrypt(plain)
}

/** Returns the plaintext, or null if the value can't be decrypted (wrong key / tampered). */
export function openSecret(value: string | null | undefined): string | null {
  if (!value) return null
  if (!isSealed(value)) return value // legacy plaintext
  try {
    return decrypt(value.slice(PREFIX.length))
  } catch {
    console.error("[SECRETS] A sealed secret could not be decrypted (check ENCRYPTION_KEY).")
    return null
  }
}
