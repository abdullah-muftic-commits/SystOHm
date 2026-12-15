import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { audit } from '@/lib/events';
import { loadContributions, CONTRIBUTION_CATEGORIES, CATEGORY_KEYS, groupByCategory } from '@/lib/contributions';

const csv = (v: unknown) => { const s = v == null ? '' : Array.isArray(v) ? v.join('; ') : v instanceof Date ? v.toISOString().slice(0, 10) : String(v); return /[",\n\r]/.test(s) || /^[=+\-@\t\r]/.test(s) ? `"${(/^[=+\-@\t\r]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };
const md = (s: string) => s.replace(/([\\`*_[\]<>#|])/g, '\\$1');

/**
 * Personal contribution summary for professional records (section 19). Runs with the requester's
 * permissions, so an export of a colleague's record contains only what the requester may see.
 */
export async function GET(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u || u.isGuest) return new NextResponse('Unauthorized', { status: 401 });
  const sp = req.nextUrl.searchParams;
  const personId = /^[0-9a-f-]{36}$/.test(sp.get('person') ?? '') ? sp.get('person')! : u.id;
  const format = ['md', 'csv', 'json'].includes(sp.get('format') ?? '') ? sp.get('format')! : 'md';
  const origin = process.env.APP_URL || req.nextUrl.origin;

  const d = await asUser(u.id, async (tx) => {
    const [person] = await tx<{ fullName: string; academicTitle: string | null; institution: string | null; orcid: string | null }[]>`
      select full_name, academic_title, institution, orcid from member_directory where id = ${personId}`;
    if (!person) return null;
    const [period] = sp.get('period') ? await tx<{ code: string; name: string; startsOn: Date; endsOn: Date }[]>`select code, name, starts_on, ends_on from grant_periods where code = ${sp.get('period')}` : [];
    const items = await loadContributions(tx, personId, { from: period?.startsOn ?? null, to: period ? new Date(new Date(period.endsOn).getTime() + 86_399_000) : null });
    await audit(tx, 'contribution.record_exported', { new: { person: personId, format, period: period?.code ?? null, items: items.length } });
    return { person, period, items };
  });
  if (!d) return new NextResponse('Not found', { status: 404 });
  const name = [d.person.academicTitle, d.person.fullName].filter(Boolean).join(' ');
  const stamp = new Date().toISOString().slice(0, 10);
  const slug = d.person.fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'member';
  const file = `systohm-contributions-${slug}-${stamp}`;
  const headers = (type: string, ext: string) => ({ 'content-type': type, 'content-disposition': `attachment; filename="${file}.${ext}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });

  if (format === 'json') {
    const body = {
      format: 'systohm-contribution-record/1', generatedAt: new Date().toISOString(), action: 'COST Action CA25122 (SystOHm)',
      person: { name, institution: d.person.institution, orcid: d.person.orcid }, period: d.period ? { code: d.period.code, name: d.period.name } : null,
      note: 'A record of documented contributions, not a measure of productivity or authorship entitlement.',
      items: d.items.map((i) => ({ category: i.category, categoryLabel: CONTRIBUTION_CATEGORIES[i.category].label, title: i.title, detail: i.detail, date: i.date.toISOString().slice(0, 10),
        url: i.href ? origin + i.href : i.link ?? null, workingGroup: i.groupCode, creditRoles: i.creditRoles, source: i.source })),
    };
    return new NextResponse(JSON.stringify(body, null, 2), { headers: headers('application/json; charset=utf-8', 'json') });
  }
  if (format === 'csv') {
    const head = ['date', 'category', 'title', 'detail', 'working_group', 'credit_roles', 'source', 'url'];
    const rows = d.items.map((i) => [i.date, CONTRIBUTION_CATEGORIES[i.category].label, i.title, i.detail, i.groupCode, i.creditRoles, i.source === 'self' ? 'Self-recorded' : 'Platform record', i.href ? origin + i.href : i.link].map(csv).join(','));
    return new NextResponse('﻿' + [head.join(','), ...rows].join('\r\n'), { headers: headers('text/csv; charset=utf-8', 'csv') });
  }
  const by = groupByCategory(d.items);
  const lines = [
    `# Contribution record — ${md(name)}`, '',
    `COST Action CA25122 (SystOHm)${d.person.institution ? ` · ${md(d.person.institution)}` : ''}${d.person.orcid ? ` · ORCID ${md(d.person.orcid)}` : ''}`,
    `Period: ${d.period ? `${md(d.period.name)} (${d.period.startsOn.toISOString().slice(0, 10)} – ${d.period.endsOn.toISOString().slice(0, 10)})` : 'whole Action to date'} · generated ${stamp}`, '',
    '> This is a record of documented contributions. It is not a measure of productivity, and activity counts are deliberately excluded. Entries marked *self-recorded* were added by the member.', '',
  ];
  for (const k of CATEGORY_KEYS) {
    const list = by.get(k)!;
    if (!list.length) continue;
    lines.push(`## ${CONTRIBUTION_CATEGORIES[k].label}`, '');
    for (const i of list) {
      const bits = [i.date.toISOString().slice(0, 10), i.groupCode, i.detail, i.creditRoles.length ? `CRediT: ${i.creditRoles.join(', ')}` : null, i.source === 'self' ? '*self-recorded*' : null].filter(Boolean);
      lines.push(`- **${md(i.title)}** — ${bits.map((b) => (b === '*self-recorded*' ? b : md(String(b)))).join(' · ')}`);
    }
    lines.push('');
  }
  if (!d.items.length) lines.push('_No contributions recorded for this period._');
  return new NextResponse(lines.join('\n'), { headers: headers('text/markdown; charset=utf-8', 'md') });
}
