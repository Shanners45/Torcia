// Which store (organization) a signed-in person is working in. One login can own several stores
// and be a team member of others; the choice is kept in a cookie that the server re-checks on every request.

/** Cookie with the active store's id. Readable by the browser so the dashboard can pick the same store. */
export const ACTIVE_STORE_COOKIE = "torcia_store"

/** How many stores one login may own. Each store has its own plan, channels, team and billing. */
export const MAX_OWNED_STORES = 5

export const STORE_ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Admin", sub_admin: "Sub-admin", order_manager: "Order manager" }

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Reads the active store id from document.cookie (browser only). */
export function readActiveStoreCookie(): string | null {
  if (typeof document === "undefined") return null
  const m = document.cookie.match(new RegExp(`(?:^|; )${ACTIVE_STORE_COOKIE}=([^;]+)`))
  const v = m ? decodeURIComponent(m[1]) : null
  return v && UUID_RE.test(v) ? v : null
}
