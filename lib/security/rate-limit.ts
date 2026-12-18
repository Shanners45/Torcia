// Fixed-window rate limiter. Uses Upstash Redis (REST) when configured so limits hold across
// instances; otherwise falls back to an in-memory window (fine for a single server / local dev).

type Result = { ok: boolean; remaining: number; resetInSec: number }

const memory = new Map<string, { count: number; resetAt: number }>()

async function upstash(key: string, windowSec: number): Promise<number | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) return null
  try {
    const res = await fetch(`${url}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify([["INCR", key], ["EXPIRE", key, String(windowSec), "NX"]]),
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    })
    const data = await res.json()
    return Number(data?.[0]?.result ?? NaN)
  } catch {
    return null // Redis unreachable: fall back to memory rather than blocking traffic
  }
}

export async function rateLimit(bucket: string, id: string, limit: number, windowSec: number): Promise<Result> {
  const key = `rl:${bucket}:${id}`
  const remote = await upstash(key, windowSec)
  if (remote !== null && !Number.isNaN(remote)) {
    return { ok: remote <= limit, remaining: Math.max(0, limit - remote), resetInSec: windowSec }
  }

  const now = Date.now()
  const entry = memory.get(key)
  if (!entry || entry.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSec * 1000 })
    if (memory.size > 10_000) {
      for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k)
    }
    return { ok: true, remaining: limit - 1, resetInSec: windowSec }
  }
  entry.count++
  return { ok: entry.count <= limit, remaining: Math.max(0, limit - entry.count), resetInSec: Math.ceil((entry.resetAt - now) / 1000) }
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")
  return (fwd?.split(",")[0] || req.headers.get("x-real-ip") || "unknown").trim()
}

export function tooManyRequests(resetInSec: number) {
  return new Response(JSON.stringify({ error: "Too many requests. Please slow down and try again shortly." }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": String(resetInSec) },
  })
}
