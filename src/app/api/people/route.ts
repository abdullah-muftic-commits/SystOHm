import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';

/** People picker (members only; respects the directory privacy rules). */
export async function GET(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u || u.isGuest) return NextResponse.json({ people: [] }, { status: u ? 403 : 401 });
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 100);
  const includeGuests = req.nextUrl.searchParams.get('guests') === '1';
  const people = await asUser(u.id, (tx) => tx<{ id: string; name: string; institution: string | null; isGuest: boolean }[]>`
    select id, trim(coalesce(academic_title || ' ', '') || full_name) as name, institution, is_guest
      from member_directory
     where status = 'active' and (${includeGuests} or not is_guest)
       and (${q} = '' or full_name ilike ${'%' + q + '%'} or similarity(full_name, ${q}) > 0.25 or email ilike ${q + '%'})
     order by similarity(full_name, ${q}) desc, full_name limit 12`);
  return NextResponse.json({ people });
}
