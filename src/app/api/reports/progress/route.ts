import { type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { audit } from '@/lib/events';
import { deliverableProgress } from '@/lib/progress';
import { toCsv } from '@/lib/workspace-export';

export const dynamic = 'force-dynamic';

/**
 * Downloadable progress report for one Working Group (`?group=WG1`) or the whole Action (`?group=all`).
 * Generated under the requester's permissions; every percentage states how it was calculated.
 * Formats: md (default), html, csv (deliverables table).
 */
export async function GET(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u || u.isGuest) return new Response('Unauthorized', { status: 401 });
  const sp = req.nextUrl.searchParams;
  const code = (sp.get('group') ?? 'all').toUpperCase();
  const format = ['md', 'html', 'csv'].includes(sp.get('format') ?? '') ? sp.get('format')! : 'md';
  const origin = process.env.APP_URL || req.nextUrl.origin;
  const data = await asUser(u.id, async (tx) => {
    const groups = await tx<{ id: string; code: string; name: string; objectives: string | null }[]>`
      select id, code, name, objectives from groups where archived_at is null and (${code} = 'ALL' or upper(code) = ${code}) order by sort_order, code`;
    if (code !== 'ALL' && !groups.length) return null;
    const gids = groups.map((g) => g.id);
    const deliverables = await tx<{ id: string; code: string; title: string; groupId: string | null; dueDate: string | null; status: string | null; official: boolean; period: string | null; responsible: string | null }[]>`
      select d.resource_id as id, d.code, r.title, d.responsible_group_id as group_id, d.due_date::text, r.status, d.is_official as official, gp.code as period, app.display_name(d.responsible_user_id) as responsible
        from deliverables d join resources r on r.id = d.resource_id left join grant_periods gp on gp.id = d.grant_period_id
       where r.deleted_at is null and (${code} = 'ALL' or d.responsible_group_id = any(${gids}))
       order by d.due_date nulls last, d.code`;
    const progress = await deliverableProgress(tx, deliverables.map((d) => d.id));
    const milestones = await tx<{ code: string | null; title: string; dueDate: string | null; achieved: boolean; groupId: string | null }[]>`
      select m.code, r.title, m.due_date::text, m.achieved_at is not null as achieved, r.owner_group_id as group_id
        from milestones m join resources r on r.id = m.resource_id
       where r.deleted_at is null and (${code} = 'ALL' or r.owner_group_id = any(${gids})) order by m.due_date nulls last`;
    const tasks = await tx<{ groupId: string | null; open: number; done: number; overdue: number; done30: number }[]>`
      select r.owner_group_id as group_id,
             count(*) filter (where t.completed_at is null)::int as open, count(*) filter (where t.completed_at is not null)::int as done,
             count(*) filter (where t.completed_at is null and t.due_date < current_date)::int as overdue,
             count(*) filter (where t.completed_at > now() - interval '30 days')::int as done30
        from tasks t join resources r on r.id = t.resource_id
       where r.deleted_at is null and (${code} = 'ALL' or r.owner_group_id = any(${gids})) group by r.owner_group_id`;
    const meetings = await tx<{ groupId: string | null; held: number; upcoming: number }[]>`
      select r.owner_group_id as group_id, count(*) filter (where m.starts_at < now() and m.meeting_status <> 'cancelled')::int as held,
             count(*) filter (where m.starts_at >= now() and m.meeting_status <> 'cancelled')::int as upcoming
        from meetings m join resources r on r.id = m.resource_id where r.deleted_at is null and (${code} = 'ALL' or r.owner_group_id = any(${gids})) group by r.owner_group_id`;
    const decisions = await tx<{ groupId: string | null; title: string; decidedOn: string | null; status: string }[]>`
      select r.owner_group_id as group_id, r.title, d.decided_on::text, d.decision_status as status from decisions d join resources r on r.id = d.resource_id
       where r.deleted_at is null and d.decision_status in ('approved','implemented') and (${code} = 'ALL' or r.owner_group_id = any(${gids})) order by d.decided_on desc nulls last limit 50`;
    await audit(tx, 'report.progress_exported', { new: { group: code, format } });
    return { groups, deliverables, progress, milestones, tasks, meetings, decisions };
  });
  if (!data) return new Response('Not found', { status: 404 });
  const today = new Date().toISOString().slice(0, 10);
  const name = `systohm-progress-${code === 'ALL' ? 'action' : code.toLowerCase()}-${today}`;

  if (format === 'csv') {
    const gcode = new Map(data.groups.map((g) => [g.id, g.code]));
    const rows = data.deliverables.map((d) => ({ code: d.code, title: d.title, group: d.groupId ? gcode.get(d.groupId) ?? '' : '', grantPeriod: d.period, due: d.dueDate, status: d.status,
      official: d.official ? 'yes' : 'no', progressPercent: data.progress[d.id]?.percent ?? 0, method: data.progress[d.id]?.method ?? '', basis: data.progress[d.id]?.basis ?? '', link: `${origin}/deliverables/${d.id}` }));
    return new Response(toCsv(rows), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}.csv"`, 'cache-control': 'no-store' } });
  }

  const e = (s: string) => s.replace(/([\\`*_[\]<>#|])/g, '\\$1');
  const L: string[] = [`# Progress report — ${code === 'ALL' ? 'whole Action' : `${e(data.groups[0].code)} ${e(data.groups[0].name)}`}`, '',
    `COST Action CA25122 (SystOHm) · prepared ${today} by ${e(u.name)}`, '',
    '> Generated from records in SystOHm Connect and limited to what the preparer may see. Deliverable progress is calculated as stated in the “Basis” column: completed linked tasks, achieved linked milestones, or a value entered by the responsible leader. Only deliverables marked “official” come from the Action’s approved work plan.', ''];
  const sections = code === 'ALL' ? [...data.groups, { id: null as unknown as string, code: 'Action-wide', name: 'Not assigned to a group', objectives: null }] : data.groups;
  for (const g of sections) {
    const dels = data.deliverables.filter((d) => (d.groupId ?? null) === (g.id ?? null));
    const ms = data.milestones.filter((m) => (m.groupId ?? null) === (g.id ?? null));
    const t = data.tasks.find((x) => (x.groupId ?? null) === (g.id ?? null));
    const m = data.meetings.find((x) => (x.groupId ?? null) === (g.id ?? null));
    const ds = data.decisions.filter((x) => (x.groupId ?? null) === (g.id ?? null));
    if (code === 'ALL' && !dels.length && !ms.length && !t && !m && !ds.length) continue;
    if (code === 'ALL') L.push(`## ${e(g.code)} — ${e(g.name)}`, '');
    L.push('### Deliverables', '');
    if (dels.length) {
      L.push('| Code | Deliverable | Due | Status | Progress | Basis |', '|---|---|---|---|---:|---|');
      for (const d of dels) { const p = data.progress[d.id]; L.push(`| ${e(d.code)}${d.official ? ' (official)' : ''} | [${e(d.title)}](${origin}/deliverables/${d.id}) | ${d.dueDate ?? '—'} | ${d.status ?? '—'} | ${p?.percent ?? 0}% | ${e(p?.basis ?? '')} |`); }
    } else L.push('No deliverables recorded.');
    L.push('', '### Milestones', '', ...(ms.length ? ms.map((x) => `- ${x.achieved ? '✓' : '○'} ${x.code ? `${e(x.code)} ` : ''}${e(x.title)}${x.dueDate ? ` (due ${x.dueDate})` : ''}`) : ['No milestones recorded.']), '');
    L.push('### Activity', '', `- Tasks: ${t?.open ?? 0} open (${t?.overdue ?? 0} overdue), ${t?.done ?? 0} completed, ${t?.done30 ?? 0} in the last 30 days`, `- Meetings: ${m?.held ?? 0} held, ${m?.upcoming ?? 0} upcoming`, '');
    L.push('### Recorded decisions', '', ...(ds.length ? ds.map((x) => `- ${e(x.title)} (${x.status}${x.decidedOn ? `, ${x.decidedOn}` : ''})`) : ['None recorded.']), '');
  }
  const mdText = L.join('\n');
  if (format === 'html') {
    const { marked } = await import('marked');
    const body = await marked.parse(mdText.replace(/<(?!https?:)/g, '&lt;'));
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${name}</title><style>body{font:15px/1.6 system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#18201B}table{border-collapse:collapse;width:100%}td,th{border:1px solid #DCE1D9;padding:.35rem .5rem;text-align:left;vertical-align:top}th{background:#EEF1EC}blockquote{border-left:3px solid #163020;margin:0;padding-left:1rem;color:#5A665E}h1,h2{font-weight:600}a{color:#163020}</style>${body}</html>`;
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-disposition': `attachment; filename="${name}.html"`, 'cache-control': 'no-store' } });
  }
  return new Response(mdText, { headers: { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="${name}.md"`, 'cache-control': 'no-store' } });
}
