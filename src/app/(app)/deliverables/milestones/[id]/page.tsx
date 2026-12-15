import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Milestone as MilestoneIcon, CircleCheck } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource, touchView } from '@/lib/resources';
import { loadResourceContext } from '@/lib/resource-view';
import { Card, CardHeader, GroupTag, Badge, DefList } from '@/components/ui';
import { ActionButton } from '@/components/ui-client';
import { CommentsPanel, LinksPanel } from '@/components/resource-client';
import { ActivityFeed } from '@/components/items';
import { setMilestoneAchieved } from '../../actions';
import { fmtDay, daysUntil } from '@/lib/time';

export default async function MilestonePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'milestone');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [m] = await tx<{ code: string | null; dueDate: string; achievedAt: Date | null; periodName: string | null; deliverableId: string | null; deliverableTitle: string | null }[]>`
      select m.code, m.due_date::text, m.achieved_at, gp.name as period_name, case when app.can_view(m.deliverable_id) then m.deliverable_id end as deliverable_id, dr.title as deliverable_title
        from milestones m left join grant_periods gp on gp.id = m.grant_period_id left join resources dr on dr.id = m.deliverable_id where m.resource_id = ${id}`;
    const ctx = await loadResourceContext(tx, u.id, r);
    return { r, m, ctx };
  });
  if (!d) notFound();
  const { r, m, ctx } = d;
  const days = daysUntil(m.dueDate);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <nav className="text-xs text-muted"><Link href="/deliverables" className="hover:text-ink">Work plan</Link></nav>
      <Card className="relative overflow-hidden p-6 animate-rise">
        <div className="flex flex-wrap items-center gap-2 text-xs">{m.code && <span className="font-mono font-semibold text-muted">{m.code}</span>}<GroupTag code={r.groupCode} color={r.groupColor} />
          {m.achievedAt ? <Badge tone="success"><CircleCheck className="h-3 w-3" />Achieved {fmtDay(m.achievedAt)}</Badge> : <Badge tone={days !== null && days < 0 ? 'danger' : 'info'}>{days !== null && days < 0 ? `${-days} days overdue` : `Due in ${days} days`}</Badge>}</div>
        <h1 className="mt-2 flex items-center gap-3 font-display text-2xl font-semibold text-ink"><MilestoneIcon className="h-6 w-6 text-accent" />{r.title}</h1>
        {r.description && <p className="mt-2 text-ink-2">{r.description}</p>}
        <div className="mt-4"><DefList items={[['Date', fmtDay(m.dueDate)], ['Grant period', m.periodName ?? '—'], ['Deliverable', m.deliverableId ? <Link key="d" href={`/deliverables/${m.deliverableId}`} className="text-primary hover:underline">{m.deliverableTitle}</Link> : '—']]} /></div>
        {r.level >= 3 && <div className="mt-4"><ActionButton action={setMilestoneAchieved.bind(null, id, !m.achievedAt)} variant={m.achievedAt ? 'secondary' : 'primary'}>{m.achievedAt ? 'Reopen' : 'Mark as achieved'}</ActionButton></div>}
      </Card>
      <Card><CardHeader title="Discussion" /><div className="px-5 pb-5"><CommentsPanel resourceId={id} comments={ctx.comments} canComment={r.level >= 2} userId={u.id} canResolveAll={r.level >= 3} /></div></Card>
      <div className="grid gap-5 md:grid-cols-2">
        <Card><CardHeader title="Related" /><div className="px-4 pb-4"><LinksPanel id={id} canEdit={r.level >= 3} links={ctx.links} /></div></Card>
        <Card><CardHeader title="History" /><div className="px-2 pb-3"><ActivityFeed items={ctx.activity} tz={u.timezone} /></div></Card>
      </div>
    </div>
  );
}
