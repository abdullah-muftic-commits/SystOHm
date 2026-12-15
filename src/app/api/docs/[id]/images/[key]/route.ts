import { type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource } from '@/lib/resources';
import { getObject } from '@/lib/storage';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; key: string }> }) {
  const { id, key } = await params;
  const u = await getCurrentUser();
  if (!u) return new Response('Unauthorised', { status: 401 });
  if (!/^[0-9a-f-]{36}\.(png|jpg|gif|webp)$/.test(key)) return new Response('Not found', { status: 404 });
  const ok = await asUser(u.id, async (tx) => !!(await getResource(tx, id, 'document')));
  if (!ok) return new Response('Not found', { status: 404 });
  try {
    const data = await getObject(`doc-images/${id}/${key}`);
    const ext = key.split('.').pop()!;
    return new Response(new Uint8Array(data), { headers: { 'Content-Type': `image/${ext === 'jpg' ? 'jpeg' : ext}`, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
  } catch { return new Response('Not found', { status: 404 }); }
}
