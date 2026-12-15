import { NextResponse, type NextRequest } from 'next/server';
import { sys } from '@/lib/db';
import { sha256 } from '@/lib/crypto';
import { createSession, securityAudit } from '@/lib/auth';

/** One-time, 15-minute email sign-in links. */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') ?? '';
  const base = process.env.APP_URL || req.nextUrl.origin;
  const [row] = await sys<{ id: string; userId: string; mfaEnabled: boolean }[]>`
    update auth_tokens t set used_at = now()
      from users u
     where t.token_hash = ${sha256(token)} and t.purpose = 'magic_link' and t.used_at is null and t.expires_at > now()
       and u.id = t.user_id and u.status = 'active'
    returning t.id, t.user_id, u.mfa_enabled`;
  if (!row) return NextResponse.redirect(new URL('/login?error=link', base));
  await createSession(row.userId, !row.mfaEnabled);
  await securityAudit(row.userId, 'auth.login', { method: 'magic_link' });
  return NextResponse.redirect(new URL(row.mfaEnabled ? '/login/mfa' : '/', base));
}
