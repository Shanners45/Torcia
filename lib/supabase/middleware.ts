import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const path = request.nextUrl.pathname

  // Two-factor owed: signed in with a password but the authenticator code hasn't been entered yet.
  // (Read from the session token; no network call.)
  let mfaPending = false
  if (user) {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    mfaPending = aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2'
  }
  if (mfaPending && (path.startsWith('/dashboard') || path.startsWith('/onboarding'))) {
    const url = request.nextUrl.clone()
    url.pathname = '/auth/login'
    url.search = ''
    url.searchParams.set('next', path + request.nextUrl.search)
    return NextResponse.redirect(url)
  }

  // Signed-out visitors never see the dashboard or onboarding shell.
  if (!user && (path.startsWith('/dashboard') || path.startsWith('/onboarding'))) {
    const url = request.nextUrl.clone()
    url.pathname = '/auth/login'
    url.search = ''
    url.searchParams.set('next', path + request.nextUrl.search)
    return NextResponse.redirect(url)
  }

  // Admin console: signed-out staff go to the admin sign-in (role + 2FA are checked on the server).
  if (!user && path.startsWith('/admin') && path !== '/admin/login') {
    const url = request.nextUrl.clone()
    url.pathname = '/admin/login'
    url.search = ''
    url.searchParams.set('next', path)
    const res = NextResponse.redirect(url)
    res.headers.set('X-Robots-Tag', 'noindex, nofollow')
    return res
  }
  if (path.startsWith('/admin')) supabaseResponse.headers.set('X-Robots-Tag', 'noindex, nofollow')

  // Redirect logged-in users away from auth pages (not the code exchange, the reset form, or a pending 2FA step)
  if (user && !mfaPending && path.startsWith('/auth') && path !== '/auth/callback' && path !== '/auth/reset') {
    const url = request.nextUrl.clone()
    url.pathname = '/dashboard'
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
