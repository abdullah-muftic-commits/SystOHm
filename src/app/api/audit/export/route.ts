import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { queryAudit } from '@/lib/audit-query';
import { audit } from '@/lib/events';

const csv = (v: unknown) => { const s = v == null ? '' : typeof v === 'string' ? v : v instanceof Date ? v.toISOString() : JSON.stringify(v); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };

/** CSV export of the audit entries visible to the requester. The export itself is audited. */
export async function GET(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u || u.isGuest) return new NextResponse('Unauthorized', { status: 401 });
  const sp = Object.fromEntries(req.nextUrl.searchParams);
  const rows = await asUser(u.id, async (tx) => {
    const r = await queryAudit(tx, { ...sp, security: sp.security === '1', limit: 5000 });
    await audit(tx, 'audit.exported', { security: true, new: { filters: sp, rows: r.length } });
    return r;
  });
  const head = ['id', 'occurred_at', 'actor', 'event_type', 'security', 'resource_id', 'resource_title', 'group', 'old_value', 'new_value', 'hash'];
  const body = rows.map((r) => [r.id, r.occurredAt, r.actorName, r.eventType, r.security, r.resourceId, r.resourceTitle, r.groupCode, r.oldValue, r.newValue, r.hash].map(csv).join(','));
  return new NextResponse([head.join(','), ...body].join('\r\n'), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="systohm-audit-${new Date().toISOString().slice(0, 10)}.csv"`, 'cache-control': 'no-store' },
  });
}
