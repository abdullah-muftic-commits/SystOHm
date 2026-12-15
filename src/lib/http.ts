import 'server-only';

/**
 * Redirect to a path on this site with a relative Location header, so the browser stays on the address
 * it is using. Behind a forwarding proxy (GitHub Codespaces, some reverse proxies) the server sees
 * itself as http://localhost:3000; an absolute URL built from the request would send people there.
 * Absolute targets (for example signed S3 download URLs) are passed through unchanged.
 */
export function redirectTo(target: string, status: 302 | 303 | 307 = 307) {
  const safe = /^https?:\/\//i.test(target) || (target.startsWith('/') && !target.startsWith('//')) ? target : '/';
  return new Response(null, { status, headers: { location: safe, 'cache-control': 'no-store' } });
}

/** Public base address of the application, for links that leave the browser (emails, calendar files). */
export function publicOrigin(req: Request) {
  return (process.env.APP_URL || new URL(req.url).origin).replace(/\/$/, '');
}
