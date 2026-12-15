import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';

/** Duplicate detection: given SHA-256 hashes computed in the browser, returns matching files the user can already see. */
export async function POST(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ duplicates: [] }, { status: 401 });
  const { hashes } = (await req.json().catch(() => ({}))) as { hashes?: string[] };
  const list = (hashes ?? []).filter((h) => /^[0-9a-f]{64}$/.test(h)).slice(0, 200);
  if (!list.length) return NextResponse.json({ duplicates: [] });
  const duplicates = await asUser(u.id, (tx) => tx<{ sha256: string; id: string; title: string; groupCode: string | null }[]>`
    select distinct on (v.sha256, r.id) v.sha256, r.id, r.title, g.code as group_code
      from file_versions v join resources r on r.id = v.resource_id left join groups g on g.id = r.owner_group_id
     where v.sha256 = any(${list}) and r.deleted_at is null`);
  return NextResponse.json({ duplicates });
}
