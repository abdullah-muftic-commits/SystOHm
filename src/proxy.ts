import { NextResponse, type NextRequest } from 'next/server';

/**
 * Content Security Policy with a fresh nonce for every page request. Scripts run only when Next.js (or our
 * own inline theme script) carries the nonce; nothing may be loaded from third-party origins except the
 * configured realtime server and, when S3 storage is used, the storage endpoint for previews and downloads.
 * Inline style attributes are allowed (React style props); inline event handlers and eval are not.
 */
const origin = (u?: string) => { try { return u ? new URL(u).origin : ''; } catch { return ''; } };

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV === 'development';
  const realtime = origin(process.env.NEXT_PUBLIC_REALTIME_URL || process.env.REALTIME_URL || 'ws://localhost:1234');
  const storage = process.env.STORAGE_DRIVER === 's3' ? origin(process.env.S3_PUBLIC_URL || process.env.S3_ENDPOINT) : '';
  const https = (process.env.APP_URL ?? '').startsWith('https://');
  const csp = [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' blob: data: ${storage}`.trim(),
    `media-src 'self' blob: ${storage}`.trim(),
    `font-src 'self' data:`,
    `connect-src 'self' ${realtime} ${dev ? 'ws://localhost:* ws://127.0.0.1:*' : ''}`.replace(/\s+/g, ' ').trim(),
    `frame-src 'self' blob: ${storage}`.trim(),
    `worker-src 'self' blob:`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'self'`,
    ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  return res;
}

export const config = {
  matcher: [{
    source: '/((?!api|_next/static|_next/image|favicon.ico|robots.txt).*)',
    missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }],
  }],
};
