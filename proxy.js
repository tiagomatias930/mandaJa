import { NextResponse } from 'next/server';

const SESSION_COOKIE = 'mandaja_session';

const PUBLIC_API_PREFIXES = [
  '/api/health',
  '/api/auth/',
  '/api/webhooks/wipay',
];

function applySecurityHeaders(response) {
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  return response;
}

function isProtectedApi(pathname) {
  if (!pathname.startsWith('/api/')) return false;
  if (PUBLIC_API_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix))) {
    return false;
  }
  return pathname.startsWith('/api/me') || pathname.startsWith('/api/admin') || pathname.startsWith('/api/deposits');
}

function isAdminPage(pathname) {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

function hasSessionCredential(request) {
  const authHeader = request.headers.get('authorization') || '';
  if (/^Bearer\s+\S+/i.test(authHeader)) return true;
  const sessionCookie = request.cookies.get(SESSION_COOKIE)?.value;
  return Boolean(sessionCookie && sessionCookie.trim().length > 0);
}

export function proxy(request) {
  const { pathname } = request.nextUrl;

  if (isProtectedApi(pathname)) {
    if (!hasSessionCredential(request)) {
      const denied = NextResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Sessão expirada. Faça login novamente.' } },
        { status: 401 },
      );
      denied.headers.set('Cache-Control', 'no-store');
      return applySecurityHeaders(denied);
    }

    const response = NextResponse.next();
    response.headers.set('Cache-Control', 'no-store');
    return applySecurityHeaders(response);
  }

  if (isAdminPage(pathname)) {
    const response = NextResponse.next();
    response.headers.set('Cache-Control', 'no-store, must-revalidate');
    return applySecurityHeaders(response);
  }

  return applySecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|icon-192.png|icon-512.png|logo.png|manifest.webmanifest|sw.js|.*\\.(?:png|jpg|jpeg|svg|webp|ico|mp3|wav)$).*)',
  ],
};
