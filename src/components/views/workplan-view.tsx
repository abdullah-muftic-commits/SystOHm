import Link from 'next/link';
import { Flag, Milestone as MilestoneIcon, Info, ShieldCheck, FlaskConical } from 'lucide-react';
import type { CurrentUser } from '@/lib/auth';
import { can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { deliverableProgress } from '@/lib/progress';
import { Card, CardHeader, EmptyState, GroupTag, Badge, Progress } from '@/components/ui';
import { NewDeliverableButton, NewMilestoneButton, GrantPeriodsEditor } from './workplan-client';
import { fmtDay, daysUntil } from '@/lib/time';
import { cn } from '@/lib/utils';

type D = { id: string; code: string; title: string; dueDate: string | null; status: string; isOfficial: boolean; officialSource: string | null; groupId: string | null; groupCode: string | null; groupColor: string | null; responsibleName: string | null; periodCode: string | null };
type M = { id: string; code: string | null; title: string; dueDate: string; achievedAt: Date | null; groupId: string | null; groupCode: string | null; groupColor: string | null; deliverableId: string | null };

export async function WorkplanView({ u, groupId, sp }: { u: CurrentUser; groupId?: string; sp: Record<string, string | undefined> }) {
  const data = await asUser(u.id, async (tx) => {
    const periods = await tx<{ id: string; code: string; name: string; startsOn: string; endsOn: string; notes: string | null }[]>`select id, code, name, starts_on::text, ends_on::text, notes from grant_periods order by starts_on`;
    const deliverables = await tx<D[]>`
      select r.id, d.code, r.title, d.due_date::text, r.status, d.is_official, d.official_source, r.owner_group_id as group_id, g.code as group_code, g.color as group_color,
             app.display_name(d.responsible_user_id) as responsible_name, gp.code as period_code
        from deliverables d join resources r on r.id = d.resource_id left join groups g on g.id = r.owner_group_id left join grant_periods gp on gp.id = d.grant_period_id
       where r.deleted_at is null and (${groupId ?? null}::uuid is null or r.owner_group_id = ${groupId ?? null}::uuid or d.responsible_group_id = ${groupId ?? null}::uuid)
       order by d.due_date nulls last, d.code`;
    const milestones = await tx<M[]>`
      select r.id, m.code, r.title, m.due_date::text, m.achieved_at, r.owner_group_id as group_id, g.code as group_code, g.color as group_color, m.deliverable_id
        from milestones m join resources r on r.id = m.resource_id left join groups g on g.id = r.owner_group_id
       where r.deleted_at is null and (${groupId ?? null}::uuid is null or r.owner_group_id = ${groupId ?? null}::uuid) order by m.due_date`;
    const progress = await deliverableProgress(tx, deliverables.map((d) => d.id));
    const groups = await tx<{ id: string; code: string; color: string; name: string }[]>`select id, code, color, name from groups where archived_at is null and (${groupId ?? null}::uuid is null or id = ${groupId ?? null}::uuid) order by sort_order`;
    return { periods, deliverables, milestones, progress, groups };
  });
  const manager = can(u, 'deliverables.manage');
  const official = data.deliverables.filter((d) => d.isOfficial).length;
  const start = data.periods[0] ? new Date(data.periods[0].startsOn) : new Date('2026-10-23');
  const end = data.periods.length ? new Date(data.periods[data.periods.length - 1].endsOn) : new Date('2030-10-22');
  const span = +end - +start;
  const pos = (d: string | Date) => Math.max(0, Math.min(100, ((+new Date(d) - +start) / span) * 100));
  const now = pos(new Date());
  const lanes = data.groups.filter((g) => data.deliverables.some((d) => d.groupId === g.id) || data.milestones.some((m) => m.groupId === g.id));
  const years: number[] = []; for (let y = start.getFullYear() + 1; y <= end.getFullYear(); y++) years.push(y);
  const groupOpts = u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }));
  return (
    <div className="space-y-5">
      <div className={cn('flex items-start gap-3 rounded-2xl border p-4 text-sm', official ? 'border-primary/30 bg-primary-soft/40' : 'border-ochre/40 bg-ochre/10')}>
        {official ? <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" /> : <FlaskConical className="mt-0.5 h-5 w-5 shrink-0 text-ochre" />}
        <div className="text-ink-2">
          {official ? <><b className="text-ink">{official} official deliverable{official > 1 ? 's' : ''}</b> recorded from the Memorandum of Understanding. Items marked “Internal” are working outputs, not formal COST deliverables.</>
            : <><b className="text-ink">No official deliverables have been recorded yet.</b> Items shown are internal outputs or clearly marked examples. Official deliverables must be entered from the Memorandum of Understanding by an authorised work-plan manager — the platform never invents them.</>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-lg font-semibold text-ink">Four-year timeline</h2>
        <span className="text-xs text-muted">{fmtDay(start)} – {fmtDay(end)}</span>
        <div className="ml-auto flex gap-2">
          {groupOpts.length > 0 && <NewMilestoneButton groups={groupOpts} periods={data.periods.map((p) => ({ id: p.id, code: p.code }))} deliverables={data.deliverables.map((d) => ({ id: d.id, label: `${d.code} ${d.title}` }))} defaultGroup={groupId ?? null} />}
          {(groupOpts.length > 0 || manager) && <NewDeliverableButton groups={groupOpts} periods={data.periods.map((p) => ({ id: p.id, code: p.code }))} canOfficial={manager} defaultGroup={groupId ?? null} openInitially={sp.new === '1'} />}
        </div>
      </div>
      <Card className="overflow-x-auto p-0">
        <div className="min-w-[760px] p-5">
          <div className="relative ml-20 h-10">
            {data.periods.map((p, i) => (
              <div key={p.id} className={cn('absolute top-0 flex h-full flex-col justify-center rounded-lg px-2 text-[11px]', i % 2 ? 'bg-surface-2' : 'bg-primary-soft/60')} style={{ left: `${pos(p.startsOn)}%`, width: `${pos(p.endsOn) - pos(p.startsOn)}%` }} title={`${p.name}: ${fmtDay(p.startsOn)} – ${fmtDay(p.endsOn)}`}>
                <b className="font-semibold text-ink">{p.code}</b><span className="truncate text-muted">{fmtDay(p.startsOn)}</span>
              </div>
            ))}
          </div>
          <div className="relative mt-2">
            <div className="pointer-events-none absolute inset-y-0 left-20 right-0">
              {years.map((y) => <div key={y} className="absolute inset-y-0 border-l border-dashed border-line" style={{ left: `${pos(`${y}-01-01`)}%` }}><span className="absolute -top-0.5 left-1 text-[10px] text-muted">{y}</span></div>)}
              {now > 0 && now < 100 && <div className="absolute inset-y-0 z-10 w-0.5 bg-accent" style={{ left: `${now}%` }}><span className="absolute -top-1 -translate-x-1/2 rounded bg-accent px-1 text-[9px] font-bold uppercase text-white">Today</span></div>}
            </div>
            {lanes.length === 0 && <p className="py-6 pl-20 text-sm text-muted">Nothing on the timeline yet.</p>}
            {lanes.map((g) => (
              <div key={g.id} className="relative flex h-14 items-center border-b border-line/60 last:border-0">
                <div className="w-20 shrink-0"><GroupTag code={g.code} color={g.color} /></div>
                <div className="relative h-full flex-1">
                  <div className="absolute inset-x-0 top-1/2 h-px" style={{ background: `color-mix(in oklab, ${g.color} 35%, transparent)` }} />
                  {data.milestones.filter((m) => m.groupId === g.id).map((m) => (
                    <Link key={m.id} href={`/deliverables/milestones/${m.id}`} title={`${m.code ?? ''} ${m.title} — ${fmtDay(m.dueDate)}`} className="group absolute top-1/2 z-[5] -translate-x-1/2 -translate-y-1/2" style={{ left: `${pos(m.dueDate)}%` }}>
                      <span className={cn('block h-3.5 w-3.5 rotate-45 border-2 transition', m.achievedAt ? 'border-transparent' : 'bg-surface')} style={{ borderColor: g.color, background: m.achievedAt ? g.color : undefined }} />
                    </Link>
                  ))}
                  {data.deliverables.filter((d) => d.groupId === g.id && d.dueDate).map((d) => {
                    const p = data.progress[d.id];
                    return (
                      <Link key={d.id} href={`/deliverables/${d.id}`} title={`${d.code} ${d.title} — due ${fmtDay(d.dueDate)} · ${p?.percent ?? 0}%`} className="group absolute top-1/2 z-[6] -translate-x-1/2 -translate-y-full pb-1" style={{ left: `${pos(d.dueDate!)}%` }}>
                        <span className={cn('flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-semibold shadow-sm transition group-hover:shadow-md', d.isOfficial ? 'text-white' : 'border-dashed bg-surface text-ink-2')}
                          style={d.isOfficial ? { background: g.color, borderColor: g.color } : { borderColor: g.color }}><Flag className="h-2.5 w-2.5" />{d.code}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-4 pl-20 text-[11px] text-muted">
            <span className="flex items-center gap-1"><span className="rounded bg-primary px-1 text-[9px] font-bold text-primary-fg">D1</span>Official deliverable</span>
            <span className="flex items-center gap-1"><span className="rounded border border-dashed border-line-strong px-1 text-[9px] font-bold">EX</span>Internal / example output</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rotate-45 border-2 border-primary" />Milestone</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rotate-45 bg-primary" />Achieved</span>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Deliverables" icon={<Flag />} subtitle="Progress is calculated transparently — the basis is shown for each item." />
        {data.deliverables.length === 0 ? <div className="px-5 pb-5"><EmptyState title="No deliverables">Work-plan managers record official deliverables here.</EmptyState></div> : (
          <ul className="divide-y divide-line">
            {data.deliverables.map((d) => {
              const p = data.progress[d.id]; const days = daysUntil(d.dueDate);
              return (
                <li key={d.id} className="grid gap-3 px-5 py-3.5 transition hover:bg-surface-2/40 md:grid-cols-[minmax(0,1fr)_14rem_9rem]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5"><span className="font-mono text-xs font-semibold text-muted">{d.code}</span><GroupTag code={d.groupCode} color={d.groupColor} />
                      {d.isOfficial ? <Badge tone="primary"><ShieldCheck className="h-3 w-3" />Official</Badge> : <Badge tone="ochre">Internal</Badge>}{d.periodCode && <Badge>{d.periodCode}</Badge>}
                      {d.status !== 'working' && <Badge tone={d.status === 'approved' ? 'success' : 'info'}>{d.status}</Badge>}</div>
                    <Link href={`/deliverables/${d.id}`} className="mt-1 block font-medium text-ink hover:text-primary">{d.title}</Link>
                    <p className="text-xs text-muted">Responsible: {d.responsibleName ?? '—'}</p>
                  </div>
                  <div><Progress label="Deliverable progress" value={p?.percent ?? 0} tone={p && p.percent >= 100 ? 'success' : 'accent'} /><p className="mt-1 text-[11px] text-muted">{p?.percent ?? 0}% · {p?.basis}</p></div>
                  <div className="text-right text-xs"><p className="font-medium text-ink">{d.dueDate ? fmtDay(d.dueDate) : 'No date'}</p>{days !== null && d.status !== 'approved' && <p className={cn(days < 0 ? 'text-danger' : days < 30 ? 'text-ochre' : 'text-muted')}>{days < 0 ? `${-days} days overdue` : `in ${days} days`}</p>}</div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {!groupId && (
        <Card>
          <CardHeader title="Grant periods" icon={<Info />} subtitle="COST Actions run in grant periods; reports and budgets follow them." />
          <div className="px-5 pb-5"><GrantPeriodsEditor periods={data.periods} canEdit={manager} /></div>
        </Card>
      )}
    </div>
  );
}
