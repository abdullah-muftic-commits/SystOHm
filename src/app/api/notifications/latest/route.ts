import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** The newest unread notification of the signed-in person (for the optional browser notification). */
export async function GET() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json(null, { status: 401 });
  const n = await asUser(u.id, async (tx) => (await tx<{ id: string; title: string; body: string | null; link: string | null }[]>`
    select id, title, left(body, 200) as body, link from notifications where user_id = ${u.id} and read_at is null order by updated_at desc limit 1`)[0] ?? null);
  return NextResponse.json(n, { headers: { 'cache-control': 'no-store' } });
}
