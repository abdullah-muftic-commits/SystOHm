import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { audit } from '@/lib/events';
import { loadReport, reportRange } from '@/lib/coordination';

const DAY = 86_400_000;
const md = (s: string) => s.replace(/([\\`*_[\]<>#|])/g, '\\$1');

/** Markdown coordination report, generated with the requester's own permissions. */
export async function GET(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u || u.isGuest) return new NextResponse('Unauthorized', { status: 401 });
  if (!can(u, 'coordination.reports')) return new NextResponse('Forbidden', { status: 403 });
  const sp = req.nextUrl.searchParams;
  const type = ['weekly', 'monthly', 'period'].includes(sp.get('type') ?? '') ? sp.get('type')! : 'weekly';
  const at = sp.get('at') ?? '';
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(at) ? new Date(`${at}T12:00:00Z`) : new Date();
  const origin = process.env.APP_URL || req.nextUrl.origin;
  const d = await asUser(u.id, async (tx) => {
    const periods = await tx<{ code: string; name: string; startsOn: Date; endsOn: Date }[]>`select code, name, starts_on, ends_on from grant_periods order by starts_on`;
    const range = reportRange(type, periods, sp.get('period'), anchor);
    const data = await loadReport(tx, range.from, range.to);
    await audit(tx, 'coordination.report_exported', { new: { type: range.type, from: range.from, to: range.to } });
    return { range, ...data };
  });
  const day = (x: Date) => new Date(x).toISOString().slice(0, 10);
  const L: string[] = [
    `# SystOHm coordination report — ${md(d.range.label)}`, '',
    `COST Action CA25122 (SystOHm) · ${day(d.range.from)} to ${day(new Date(d.range.to.getTime() - DAY))} · prepared ${day(new Date())} by ${md(u.name)}`, '',
    '> Generated from records on SystOHm Connect and limited to the preparer\'s permissions. Activity figures describe recorded work; they are not a measure of scientific contribution. Communication figures are message volumes only.', '',
    '## Summary', '', '| Group | Tasks done | New tasks | Overdue | Meetings | Decisions | Requests opened | Messages |', '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...d.groups.map((g) => `| ${md(g.code)} | ${g.tasksCompleted.length} | ${g.tasksCreated} | ${g.overdue} | ${g.meetings.length} | ${g.decisions.length} | ${g.requestsOpened} | ${g.messages} |`), '',
  ];
  for (const g of d.groups) {
    L.push(`## ${md(g.code)} — ${md(g.name)}`, '');
    const sec = (title: string, items: string[]) => { if (items.length) L.push(`**${title}**`, '', ...items.map((i) => `- ${i}`), ''); };
    sec('Completed tasks', g.tasksCompleted.map((t) => `[${md(t.title)}](${origin}/tasks/${t.id})`));
    sec('Meetings', g.meetings.map((m) => `${md(m.title)} (${day(m.startsAt)}${m.status === 'cancelled' ? ', cancelled' : ''})`));
    sec('Decisions', g.decisions.map((x) => `${md(x.title)} — ${x.status}`));
    sec('Approved document versions', g.docsApproved.map((x) => md(x.title)));
    sec('Deliverables', g.deliverables.map((x) => `${md(x.code)} · ${md(x.title)} — ${x.progress?.percent ?? 0}% (${md(x.progress?.basis ?? 'no basis')})${x.due ? `, due ${day(x.due)}` : ''}`));
    if (!g.tasksCompleted.length && !g.meetings.length && !g.decisions.length && !g.docsApproved.length && !g.deliverables.length) L.push('_No recorded activity in this period._', '');
  }
  L.push('## Issues to follow up', '');
  if (!d.signals.length) L.push('_No open issues._');
  for (const s of d.signals) L.push(`- **[${s.severity}]** ${md(s.title)} — ${md(s.detail)}${s.contacts.length ? ` Contact: ${md(s.contacts.map((c) => c.name).join(', '))}.` : ''}`);
  const name = `systohm-coordination-${d.range.type}-${day(d.range.from)}.md`;
  return new NextResponse(L.join('\n') + '\n', { headers: { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}
