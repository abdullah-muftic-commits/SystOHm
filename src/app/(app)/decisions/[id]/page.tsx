import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Gavel, Scale, ListChecks, History, Info, CalendarDays, CircleCheck } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource, touchView } from '@/lib/resources';
import { loadResourceContext } from '@/lib/resource-view';
import { DECISION_STATUS, DECISION_TYPES, decisionCode } from '@/lib/decisions';
import { getSettings } from '@/lib/settings';
import { ResourceToolbar, VisibilityBadge, LinksPanel, CommentsPanel } from '@/components/resource-client';
import { ActivityFeed } from '@/components/items';
import { Card, CardHeader, GroupTag, Badge, Avatar, DefList, Notice } from '@/components/ui';
import { GroupBand } from '@/components/pattern';
import { DecisionWorkflow, VoteForm } from '@/components/views/decisions-client';
import { NewTaskButton, TaskStatusDot } from '@/components/views/tasks-client';
import { RichText } from '@/components/chat/rich';
import { EditDecision } from './edit';
import { fmtDay, fmtDateTime } from '@/lib/time';

const FLOW: Record<string, string[]> = {
  draft: ['consultation', 'voting', 'approved', 'rejected', 'withdrawn'], consultation: ['voting', 'approved', 'rejected', 'draft', 'withdrawn'],
  voting: ['approved', 'rejected', 'consultation', 'withdrawn'], approved: ['amended', 'superseded'], rejected: ['draft'], amended: ['superseded'], superseded: [], withdrawn: ['draft'],
};

export default async function DecisionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const settings = await getSettings();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'decision');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [x] = await tx<{ decisionType: string; decisionBody: string; rationale: string | null; outcome: string | null; decisionStatus: string; decidedOn: string | null; proposedByName: string | null; proposedByUser: string | null;
      meetingId: string | null; meetingTitle: string | null; meetingAt: Date | null; supersedesId: string | null; supersedesTitle: string | null; supersededById: string | null; supersededByTitle: string | null;
      ownerId: string | null; ownerName: string | null; votingClosesAt: Date | null; procedureNote: string | null; proposedGroupCode: string | null }[]>`
      select d.decision_type, d.decision_body, d.rationale, d.outcome, d.decision_status, d.decided_on::text, app.display_name(d.proposed_by_user) as proposed_by_name, d.proposed_by_user,
             d.meeting_id, mr.title as meeting_title, m.starts_at as meeting_at, d.supersedes_id, sr.title as supersedes_title,
             (select r2.id from decisions d2 join resources r2 on r2.id = d2.resource_id where d2.supersedes_id = d.resource_id and r2.deleted_at is null limit 1) as superseded_by_id,
             (select r2.title from decisions d2 join resources r2 on r2.id = d2.resource_id where d2.supersedes_id = d.resource_id and r2.deleted_at is null limit 1) as superseded_by_title,
             d.implementation_owner_id as owner_id, app.display_name(d.implementation_owner_id) as owner_name, d.voting_closes_at, d.procedure_note, pg.code as proposed_group_code
        from decisions d left join resources mr on mr.id = d.meeting_id left join meetings m on m.resource_id = d.meeting_id left join resources sr on sr.id = d.supersedes_id
        left join groups pg on pg.id = d.proposed_by_group
       where d.resource_id = ${id}`;
    const votes = await tx<{ userId: string; name: string; vote: string; comment: string | null; votedAt: Date }[]>`
      select user_id, app.display_name(user_id) as name, vote, comment, voted_at from decision_votes where decision_id = ${id} order by voted_at`;
    const [{ eligible }] = r.ownerGroupId ? await tx<{ eligible: number }[]>`select count(*)::int as eligible from group_memberships where group_id = ${r.ownerGroupId} and role <> 'observer'` : [{ eligible: 0 }];
    const followUps = await tx<{ id: string; title: string; taskStatus: string; responsibleName: string | null; dueDate: string | null; level: number }[]>`
      select tr.id, tr.title, t.task_status, app.display_name(t.responsible_id) as responsible_name, t.due_date::text, app.resource_level(tr.id) as level
        from tasks t join resources tr on tr.id = t.resource_id where tr.deleted_at is null and (t.origin_id = ${id} or exists (select 1 from resource_links l where l.from_id = ${id} and l.to_id = tr.id)) order by t.due_date nulls last`;
    const others = await tx<{ id: string; title: string }[]>`select r.id, r.title from decisions d join resources r on r.id = d.resource_id where r.id <> ${id} and r.deleted_at is null and d.decision_status in ('draft','approved','consultation','voting') and app.can_edit(r.id) order by r.created_at desc limit 50`;
    const ctx = await loadResourceContext(tx, u.id, r);
    return { r, x, votes, eligible, followUps, others, ctx };
  });
  if (!d) notFound();
  const { r, x, ctx } = d;
  const st = DECISION_STATUS[x.decisionStatus];
  const tally = { for: 0, against: 0, abstain: 0 } as Record<string, number>;
  d.votes.forEach((v) => tally[v.vote]++);
  const mine = d.votes.find((v) => v.userId === u.id)?.vote ?? null;
  const canVote = x.decisionStatus === 'voting' && !u.isGuest && r.level >= 2 && (!r.ownerGroupId || u.groups.some((g) => g.groupId === r.ownerGroupId && g.role !== 'observer')) && (!x.votingClosesAt || x.votingClosesAt > new Date());
  const final = ['approved', 'rejected', 'superseded', 'amended', 'withdrawn'].includes(x.decisionStatus);
  const flow = (FLOW[x.decisionStatus] ?? []).filter((s) => r.level >= 4 || (x.decisionType === 'mc' && u.perms.includes('decisions.approve_mc')) || !['approved', 'rejected', 'superseded', 'amended'].includes(s))
    .filter((s) => x.decisionType !== 'mc' || !['approved', 'rejected'].includes(s) || u.perms.includes('decisions.approve_mc'));
  const steps = ['draft', 'consultation', 'voting', 'approved'];
  const stepIdx = steps.indexOf(x.decisionStatus);
  return (
    <div className="mx-auto w-full">
      <GroupBand code={r.groupCode} color={r.groupColor} seed={id} />
      <nav className="mb-3 text-xs text-muted"><Link href="/decisions" className="hover:text-ink">Decision register</Link></nav>
      <header className="mb-6 animate-rise">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="font-mono">{decisionCode(id, r.createdAt)}</span><GroupTag code={r.groupCode} color={r.groupColor} />
          <Badge tone={st.tone}>{st.label}</Badge><Badge>{DECISION_TYPES[x.decisionType]}</Badge><VisibilityBadge visibility={r.visibility} groups={ctx.sharedCodes} />
        </div>
        <h1 className="mt-2 font-display text-2xl leading-tight text-ink sm:text-3xl">{r.title}</h1>
        <div className="mt-3"><ResourceToolbar id={id} href={`/decisions/${id}`} title={r.title} level={r.level} canShare={r.canShare} bookmarked={ctx.bookmarked} following={ctx.following}
          pinned={r.pinned} archived={!!r.archivedAt} deleted={!!r.deletedAt} kind="decision" sharing={ctx.sharing} /></div>
        {stepIdx >= 0 && (
          <ol className="mt-5 flex max-w-xl items-center gap-2" aria-label="Decision progress">
            {steps.map((s, i) => (
              <li key={s} className="flex flex-1 items-center gap-2">
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-medium transition ${i <= stepIdx ? 'bg-primary text-primary-fg' : 'bg-surface-3 text-muted'}`}>{i < stepIdx ? <CircleCheck className="h-3.5 w-3.5" /> : i + 1}</span>
                <span className={`text-xs ${i === stepIdx ? 'font-medium text-ink' : 'text-muted'}`}>{DECISION_STATUS[s].label}</span>
                {i < steps.length - 1 && <span className={`h-px flex-1 ${i < stepIdx ? 'bg-primary' : 'bg-line'}`} />}
              </li>
            ))}
          </ol>
        )}
      </header>
      {x.supersededById && <Notice tone="warning" className="mb-4" title="Superseded">This decision was replaced by <Link href={`/decisions/${x.supersededById}`} className="font-medium underline">{x.supersededByTitle}</Link>.</Notice>}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          <Card className="p-6">
            <h2 className="mb-2 flex items-center gap-2 text-xs font-medium text-muted"><Gavel className="h-3.5 w-3.5" />Decision</h2>
            <div className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink"><RichText text={x.decisionBody} /></div>
            {x.rationale && <><h2 className="mb-2 mt-6 text-xs font-medium text-muted">Rationale</h2><div className="whitespace-pre-wrap text-sm leading-relaxed text-ink-2"><RichText text={x.rationale} /></div></>}
            {x.outcome && <><h2 className="mb-2 mt-6 text-xs font-medium text-muted">Outcome</h2><div className="whitespace-pre-wrap text-sm text-ink-2">{x.outcome}</div></>}
            {x.decisionType === 'mc' && <Notice className="mt-5" title="Formal procedure">{x.procedureNote ?? 'Management Committee decisions follow the applicable COST rules. This register documents the decision; it does not replace the formal procedure.'}</Notice>}
          </Card>
          {r.level >= 3 && !final && <EditDecision id={id} values={{ body: x.decisionBody, rationale: x.rationale, procedureNote: x.procedureNote, decidedOn: x.decidedOn, owner: x.ownerId ? { id: x.ownerId, name: x.ownerName ?? '' } : null }} />}
          {r.level >= 3 && flow.length > 0 && (
            <Card className="p-5"><h2 className="mb-3 text-sm font-medium text-ink">Next step</h2><DecisionWorkflow id={id} next={flow} decisions={d.others} />
              {x.decisionType === 'mc' && !u.perms.includes('decisions.approve_mc') && <p className="mt-3 text-xs text-muted">Only the Chair, Vice-Chair or authorised leadership can record the outcome of a Management Committee decision.</p>}
            </Card>
          )}
          {(x.decisionStatus === 'voting' || d.votes.length > 0) && (
            <Card>
              <CardHeader title="Votes" icon={<Scale />} subtitle={x.votingClosesAt ? `${x.decisionStatus === 'voting' ? 'Closes' : 'Closed'} ${fmtDateTime(x.votingClosesAt, u.timezone)}` : undefined} />
              <div className="space-y-4 px-5 pb-5">
                <div className="flex h-3 overflow-hidden rounded-full bg-surface-3" aria-label={`${tally.for} for, ${tally.against} against, ${tally.abstain} abstentions`}>
                  {(['for', 'against', 'abstain'] as const).map((k) => <span key={k} className={`h-full origin-left animate-[grow-x_0.7s_ease-out] ${k === 'for' ? 'bg-success' : k === 'against' ? 'bg-danger' : 'bg-muted/50'}`} style={{ width: `${(tally[k] / Math.max(1, d.eligible || d.votes.length)) * 100}%` }} />)}
                </div>
                <p className="text-sm text-ink-2"><b className="text-success">{tally.for}</b> for · <b className="text-danger">{tally.against}</b> against · <b>{tally.abstain}</b> abstained{d.eligible ? <> · {d.votes.length} of {d.eligible} eligible members voted</> : null}</p>
                {canVote && <VoteForm id={id} mine={mine} />}
                {d.votes.length > 0 && <ul className="divide-y divide-line rounded-xl border border-line">{d.votes.map((v) => <li key={v.userId} className="flex items-center gap-2 px-3 py-2 text-sm"><Avatar id={v.userId} name={v.name} size={22} />{v.name}<Badge tone={v.vote === 'for' ? 'success' : v.vote === 'against' ? 'danger' : 'neutral'} className="ml-auto">{v.vote}</Badge>{v.comment && <span className="max-w-[40%] truncate text-xs text-muted">“{v.comment}”</span>}</li>)}</ul>}
              </div>
            </Card>
          )}
          <Card>
            <CardHeader title="Follow-up actions" icon={<ListChecks />} action={r.level >= 2 && !u.isGuest ? <NewTaskButton label="Add follow-up" groups={u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }))} defaultGroup={r.ownerGroupId} statuses={settings.task_statuses.items} priorities={settings.task_priorities.items} projects={[]} origin={{ id }} defaults={{ title: `Implement: ${r.title}`.slice(0, 200) }} /> : undefined} />
            <ul className="px-3 pb-3">
              {d.followUps.length === 0 && <li className="px-2 pb-2 text-sm text-muted">No follow-up tasks yet.</li>}
              {d.followUps.map((t) => <li key={t.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2"><TaskStatusDot id={t.id} status={t.taskStatus} color={settings.task_statuses.items.find((s) => s.key === t.taskStatus)?.color ?? '#999'} canEdit={t.level >= 3} /><Link href={`/tasks/${t.id}`} className="flex-1 truncate text-sm text-ink hover:underline">{t.title}</Link><span className="text-xs text-muted">{t.responsibleName}{t.dueDate && ` · ${fmtDay(t.dueDate)}`}</span></li>)}
            </ul>
          </Card>
          <Card><CardHeader title="Discussion" /><div className="px-5 pb-5"><CommentsPanel resourceId={id} comments={ctx.comments} canComment={r.level >= 2} userId={u.id} canResolveAll={r.level >= 3} /></div></Card>
        </div>
        <aside className="space-y-5">
          <Card className="p-4"><DefList items={[
            ['Decision-making body', x.proposedGroupCode ?? r.groupCode ?? '—'],
            ['Proposed by', x.proposedByName ?? '—'],
            ['Date decided', x.decidedOn ? fmtDay(x.decidedOn) : 'Not yet decided'],
            ['Implementation owner', x.ownerName ?? '—'],
            ['Meeting', x.meetingId ? <Link key="m" href={`/meetings/${x.meetingId}`} className="text-primary hover:underline"><CalendarDays className="mr-1 inline h-3.5 w-3.5" />{x.meetingTitle}</Link> : '—'],
            ['Supersedes', x.supersedesId ? <Link key="s" href={`/decisions/${x.supersedesId}`} className="text-primary hover:underline">{x.supersedesTitle}</Link> : '—'],
          ]} /></Card>
          <Card><CardHeader title="Linked documents & items" /><div className="px-4 pb-4"><LinksPanel id={id} canEdit={r.level >= 3} links={ctx.links} /></div></Card>
          <Card><CardHeader title="History" icon={<History />} /><div className="px-2 pb-3"><ActivityFeed items={ctx.activity} tz={u.timezone} /></div>
            <p className="flex gap-1.5 px-4 pb-4 text-[11px] text-muted"><Info className="h-3.5 w-3.5 shrink-0" />Every change is also written to the append-only audit trail.</p></Card>
        </aside>
      </div>
    </div>
  );
}
