import { updateSession } from '@/lib/supabase/middleware'
import { NextResponse, type NextRequest } from 'next/server'
import { rateLimit, clientIp, tooManyRequests } from '@/lib/security/rate-limit'

// Server-to-server endpoints that legitimately receive cross-origin POSTs.
const EXTERNAL_CALLBACKS = ['/api/webhook/', '/api/billing/fonepay-ws', '/api/auth/meta', '/api/cron/']

// Optional host split, e.g. ADMIN_HOST=admin.torcia.tech and the merchant app on merchant.torcia.tech.
// When ADMIN_HOST is set, the admin console and its API only exist on that host.
const ADMIN_HOST = (process.env.ADMIN_HOST || '').toLowerCase()

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').toLowerCase()
  const isAdminPath = pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/api/admin/')

  if (ADMIN_HOST) {
    const onAdminHost = host === ADMIN_HOST
    if (isAdminPath && !onAdminHost) return new NextResponse('Not Found', { status: 404 })
    if (onAdminHost && !isAdminPath && !pathname.startsWith('/api/') && !pathname.startsWith('/_next')) {
      const url = request.nextUrl.clone()
      url.pathname = '/admin'
      url.search = ''
      return NextResponse.redirect(url)
    }
  }

  if (pathname.startsWith('/api/')) {
    // CSRF: browsers always send Origin on cross-site POSTs. Reject state changes from other sites.
    const method = request.method
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && !EXTERNAL_CALLBACKS.some((p) => pathname.startsWith(p))) {
      const origin = request.headers.get('origin')
      if (origin) {
        let originHost = ''
        try { originHost = new URL(origin).host.toLowerCase() } catch { /* malformed */ }
        if (!host || originHost !== host) {
          return NextResponse.json({ error: 'Cross-site request blocked' }, { status: 403 })
        }
      }
    }
    // Coarse per-IP ceiling for the whole API (individual routes have tighter limits).
    // Webhooks from Meta/banks are excluded: they come from shared provider IPs in bursts.
    if (!pathname.startsWith('/api/webhook/') && !pathname.startsWith('/api/billing/fonepay-ws')) {
      const rl = await rateLimit('api-ip', clientIp(request), 600, 60)
      if (!rl.ok) return tooManyRequests(rl.resetInSec) as unknown as NextResponse
    }
    const res = NextResponse.next()
    if (pathname.startsWith('/api/admin/')) res.headers.set('X-Robots-Tag', 'noindex, nofollow')
    return res
  }

  return await updateSession(request)
}

export const config = {
  matcher: ['/', '/dashboard/:path*', '/auth/:path*', '/onboarding/:path*', '/onboarding', '/admin', '/admin/:path*', '/api/:path*'],
}
