import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { resourceHref } from '@/lib/utils';

/** Opens a notification: marks it (and related unread mentions) read, then follows its link. Only same-site paths are followed. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await getCurrentUser();
  if (!u) return NextResponse.redirect(new URL('/login', req.url));
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.redirect(new URL('/inbox', req.url));
  const target = await asUser(u.id, async (tx) => {
    const [n] = await tx<{ link: string | null; resourceId: string | null; kind: string | null }[]>`
      update notifications n set read_at = coalesce(read_at, now()) where n.id = ${id} and n.user_id = ${u.id}
      returning n.link, n.resource_id, (select r.kind::text from resources r where r.id = n.resource_id)`;
    if (!n) return '/inbox';
    if (n.resourceId) await tx`update mentions set read_at = now() where mentioned_user_id = ${u.id} and resource_id = ${n.resourceId} and read_at is null`;
    const link = n.link && n.link.startsWith('/') && !n.link.startsWith('//') ? n.link : n.resourceId && n.kind ? resourceHref(n.kind, n.resourceId) : '/inbox';
    return link;
  });
  return NextResponse.redirect(new URL(target, req.url));
}
