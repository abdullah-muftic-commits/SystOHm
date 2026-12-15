import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { search } from '@/lib/search';

export async function GET(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const q = req.nextUrl.searchParams.get('q') ?? '';
  const limit = Math.min(50, Number(req.nextUrl.searchParams.get('limit') ?? 20));
  const results = await search(u, q, { limit, kind: req.nextUrl.searchParams.get('kind') ?? undefined });
  return NextResponse.json({ results });
}
