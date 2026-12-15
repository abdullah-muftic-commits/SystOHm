import { NextResponse } from 'next/server';
import { sys } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
export async function GET() {
  if (process.env.DEMO_MODE !== 'true') return NextResponse.json([], { status: 404 });
  const u = await getCurrentUser();
  if (!u?.isDemo) return NextResponse.json([], { status: 403 });
  const rows = await sys`select u.id, trim(coalesce(p.academic_title || ' ', '') || p.full_name) as name, coalesce(p.responsibilities, 'Working Group member') as role
                           from users u join profiles p on p.user_id = u.id where u.is_demo and u.status = 'active' order by u.created_at`;
  return NextResponse.json(rows);
}
