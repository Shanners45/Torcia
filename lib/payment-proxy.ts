// Calls the payment proxy (server.js locally, a Render service in production).
// No "@/..." imports: this file is also used by the BullMQ workers run with tsx.

export const PAYMENT_PROXY_URL = (process.env.PAYMENT_PROXY_URL || "http://127.0.0.1:3001").replace(/\/$/, "")

export async function callPaymentProxy<T = any>(path: string, body: unknown, timeoutMs = 30_000): Promise<T & { success?: boolean; message?: string }> {
  const secret = process.env.INTERNAL_API_SECRET
  if (!secret) return { success: false, message: "INTERNAL_API_SECRET is not configured" } as any
  try {
    const res = await fetch(`${PAYMENT_PROXY_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": secret },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    })
    return (await res.json()) as any
  } catch (e: any) {
    return { success: false, message: `Payment service unreachable: ${e?.message || "network error"}` } as any
  }
}
