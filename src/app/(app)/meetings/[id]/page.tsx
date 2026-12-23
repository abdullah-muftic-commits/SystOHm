import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CalendarDays, Clock, MapPin, Video, Users, ListOrdered, FileText, Gavel, ListChecks, Download, Ban, CircleCheck, Vote } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource, touchView } from '@/lib/resources';
import { loadResourceContext } from '@/lib/resource-view';
import { getSettings } from '@/lib/settings';
import { MEETING_TYPES } from '@/lib/labels';
import { DECISION_STATUS } from '@/lib/decisions';
import { ResourceToolbar, VisibilityBadge, LinksPanel, CommentsPanel } from '@/components/resource-client';
import { ActivityFeed } from '@/components/items';
import { Card, CardHeader, GroupTag, Badge, Avatar, LinkButton, btn } from '@/components/ui';
import { GroupBand } from '@/components/pattern';
import { ActionButton, ActionForm, Dialog, SubmitButton } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { RsvpButtons, AvailabilityPoll, AgendaEditor, AttendanceToggle, EditMeetingTime } from '@/components/views/meetings-client';
import { NewTaskButton, TaskStatusDot } from '@/components/views/tasks-client';
import { createMeetingDoc, setMeetingStatus, addParticipantsAction } from '../actions';
import { fmtDateTime, fmtDay } from '@/lib/time';
import { cn } from '@/lib/utils';

export default async function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const settings = await getSettings();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'meeting');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [m] = await tx<{ meetingType: string; startsAt: Date | null; endsAt: Date | null; allDay: boolean; timezone: string; location: string | null; videoUrl: string | null; meetingStatus: string;
      agendaDocId: string | null; minutesDocId: string | null; agendaVisible: boolean; minutesVisible: boolean }[]>`
      select m.meeting_type, m.starts_at, m.ends_at, m.all_day, m.timezone, m.location, m.video_url, m.meeting_status, m.agenda_doc_id, m.minutes_doc_id,
             (m.agenda_doc_id is not null and app.can_view(m.agenda_doc_id)) as agenda_visible, (m.minutes_doc_id is not null and app.can_view(m.minutes_doc_id)) as minutes_visible
        from meetings m where m.resource_id = ${id}`;
    const people = await tx<{ userId: string; name: string; rsvp: string; role: string; attended: boolean | null; isGuest: boolean }[]>`
      select p.user_id, app.display_name(p.user_id) as name, p.rsvp, p.role, p.attended, coalesce(u.is_guest, false) as is_guest
        from meeting_participants p left join users u on u.id = p.user_id where p.meeting_id = ${id}
       order by case p.role when 'organiser' then 0 when 'participant' then 1 else 2 end, 2`;
    const agenda = await tx<{ id: string; title: string; notes: string | null; ownerId: string | null; ownerName: string | null; durationMinutes: number | null; outcome: string | null; sourceId: string | null; sourceKind: string | null; sourceTitle: string | null }[]>`
      select a.id, a.title, a.notes, a.owner_id, app.display_name(a.owner_id) as owner_name, a.duration_minutes, a.outcome,
             case when app.can_view(a.source_resource_id) then a.source_resource_id end as source_id,
             case when app.can_view(a.source_resource_id) then s.kind::text end as source_kind, case when app.can_view(a.source_resource_id) then s.title end as source_title
        from meeting_agenda_items a left join resources s on s.id = a.source_resource_id where a.meeting_id = ${id} order by a.position, a.id`;
    const options = await tx<{ id: string; startsAt: Date; endsAt: Date; votes: { userId: string; name: string; availability: string }[] }[]>`
      select o.id, o.starts_at, o.ends_at, coalesce((select json_agg(json_build_object('userId', v.user_id, 'name', app.display_name(v.user_id), 'availability', v.availability)) from meeting_time_votes v where v.option_id = o.id), '[]') as votes
        from meeting_time_options o where o.meeting_id = ${id} order by o.starts_at`;
    const decisions = await tx<{ id: string; title: string; decisionStatus: string }[]>`
      select r2.id, r2.title, d.decision_status from decisions d join resources r2 on r2.id = d.resource_id where d.meeting_id = ${id} and r2.deleted_at is null`;
    const tasks = await tx<{ id: string; title: string; taskStatus: string; responsibleName: string | null; dueDate: string | null; level: number }[]>`
      select tr.id, tr.title, t.task_status, app.display_name(t.responsible_id) as responsible_name, t.due_date::text, app.resource_level(tr.id) as level
        from tasks t join resources tr on tr.id = t.resource_id where tr.deleted_at is null and t.origin_id = ${id} order by t.due_date nulls last`;
    const ctx = await loadResourceContext(tx, u.id, r);
    return { r, m, people, agenda, options, decisions, tasks, ctx };
  });
  if (!d) notFound();
  const { r, m, ctx } = d;
  const canEdit = r.level >= 3;
  const me = d.people.find((p) => p.userId === u.id);
  const tz = u.timezone;
  const past = m.endsAt ? m.endsAt < new Date() : m.startsAt ? m.startsAt < new Date() : false;
  const going = d.people.filter((p) => p.rsvp === 'yes').length;
  return (
    <div className="mx-auto w-full">
      <GroupBand code={r.groupCode} color={r.groupColor} seed={id} />
      <nav className="mb-3 text-xs text-muted"><Link href="/calendar" className="hover:text-ink">Calendar</Link></nav>
      <header className="relative mb-6 overflow-hidden rounded-sm border border-line bg-surface p-6 animate-rise"
        style={{ borderLeft: `3px solid ${r.groupColor ?? 'var(--primary)'}` }}>
        <div className="flex flex-col gap-5 md:flex-row md:items-start">
          {m.startsAt && (
            <div className="flex w-20 shrink-0 flex-col items-center overflow-hidden rounded-2xl border border-line bg-bg text-center shadow-sm">
              <span className="w-full py-1 text-[11px] font-medium text-white" style={{ background: r.groupColor ? `color-mix(in oklab, ${r.groupColor} 70%, black)` : 'var(--accent)' }}>{fmtDateTime(m.startsAt, tz, 'MMM')}</span>
              <span className="pt-1 font-display text-3xl text-ink">{fmtDateTime(m.startsAt, tz, 'd')}</span>
              <span className="pb-1.5 text-[11px] text-muted">{fmtDateTime(m.startsAt, tz, 'EEE')}</span>
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <GroupTag code={r.groupCode} color={r.groupColor} /><Badge>{MEETING_TYPES[m.meetingType]}</Badge><VisibilityBadge visibility={r.visibility} groups={ctx.sharedCodes} />
              {m.meetingStatus === 'planning' && <Badge tone="ochre">Finding a time</Badge>}
              {m.meetingStatus === 'cancelled' && <Badge tone="danger">Cancelled</Badge>}
              {m.meetingStatus === 'held' && <Badge tone="success">Held</Badge>}
            </div>
            <h1 className={cn('mt-2 font-display text-2xl leading-tight text-ink sm:text-3xl', m.meetingStatus === 'cancelled' && 'line-through decoration-2 opacity-70')}>{r.title}</h1>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-2">
              {m.startsAt ? <span className="flex items-center gap-1.5"><Clock className="h-4 w-4 text-muted" />{m.allDay ? fmtDay(m.startsAt) : `${fmtDateTime(m.startsAt, tz, 'EEEE d MMMM, HH:mm')}${m.endsAt ? '–' + fmtDateTime(m.endsAt, tz, 'HH:mm') : ''}`} <span className="text-xs text-muted">({tz.replace('_', ' ')}{tz !== m.timezone && ` · organised in ${m.timezone.replace('_', ' ')}`})</span></span>
                : <span className="flex items-center gap-1.5 text-ochre"><Clock className="h-4 w-4" />Time not decided yet</span>}
              {m.location && <span className="flex items-center gap-1.5"><MapPin className="h-4 w-4 text-muted" />{m.location}</span>}
              {m.videoUrl && <a href={m.videoUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 font-medium text-primary hover:underline"><Video className="h-4 w-4" />Join online</a>}
              <span className="flex items-center gap-1.5"><Users className="h-4 w-4 text-muted" />{going} going · {d.people.length} invited</span>
            </div>
            {r.description && <p className="mt-3 max-w-2xl whitespace-pre-wrap text-sm text-ink-2">{r.description}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {m.meetingStatus !== 'cancelled' && !past && (me || r.level >= 1) && <RsvpButtons id={id} current={me?.rsvp ?? null} />}
              {m.startsAt && <a href={`/api/meetings/${id}/ics`} className={btn('ghost', 'sm')}><Download className="h-3.5 w-3.5" />Add to calendar</a>}
              {canEdit && <EditMeetingTime id={id} startsAt={m.startsAt?.toISOString() ?? null} endsAt={m.endsAt?.toISOString() ?? null} tz={m.timezone} location={m.location} videoUrl={m.videoUrl} />}
              {canEdit && past && m.meetingStatus === 'scheduled' && <ActionButton action={setMeetingStatus.bind(null, id, 'held')} size="sm"><CircleCheck className="h-3.5 w-3.5" />Mark as held</ActionButton>}
              {canEdit && m.meetingStatus !== 'cancelled' && !past && <ActionButton action={setMeetingStatus.bind(null, id, 'cancelled')} variant="danger-ghost" size="sm" confirm="Cancel this meeting and notify participants?"><Ban className="h-3.5 w-3.5" />Cancel</ActionButton>}
              {canEdit && m.meetingStatus === 'cancelled' && <ActionButton action={setMeetingStatus.bind(null, id, 'scheduled')} size="sm">Reinstate</ActionButton>}
            </div>
          </div>
        </div>
        <div className="mt-4"><ResourceToolbar id={id} href={`/meetings/${id}`} title={r.title} level={r.level} canShare={r.canShare} bookmarked={ctx.bookmarked} following={ctx.following}
          pinned={r.pinned} archived={!!r.archivedAt} deleted={!!r.deletedAt} kind="meeting" sharing={ctx.sharing} /></div>
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          {d.options.length > 0 && m.meetingStatus === 'planning' && (
            <Card><CardHeader title="When can you meet?" icon={<Vote />} subtitle="Green columns suit most people." />
              <div className="px-5 pb-5"><AvailabilityPoll meetingId={id} options={d.options.map((o) => ({ ...o, startsAt: o.startsAt.toISOString(), endsAt: o.endsAt.toISOString() }))} me={u.id} canChoose={canEdit} tz={tz} /></div>
            </Card>
          )}
          <Card>
            <CardHeader title="Agenda" icon={<ListOrdered />} action={canEdit || m.agendaVisible ? (m.agendaDocId && m.agendaVisible ? <LinkButton href={`/docs/${m.agendaDocId}`} size="sm"><FileText className="h-3.5 w-3.5" />Agenda document</LinkButton> : canEdit ? <ActionButton action={createMeetingDoc.bind(null, id, 'agenda')} size="sm"><FileText className="h-3.5 w-3.5" />Create agenda document</ActionButton> : undefined) : undefined} />
            <div className="px-5 pb-5"><AgendaEditor meetingId={id} items={d.agenda} canEdit={canEdit} startsAt={m.startsAt?.toISOString() ?? null} tz={tz} /></div>
          </Card>
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 p-5">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent-soft text-accent"><FileText className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1"><p className="font-medium text-ink">Minutes</p><p className="text-sm text-muted">{m.minutesDocId ? (m.minutesVisible ? 'Collaborative minutes — edit together in real time.' : 'Minutes exist but are restricted.') : 'Start draft minutes pre-filled with attendance and the agenda.'}</p></div>
              {m.minutesDocId && m.minutesVisible ? <LinkButton href={`/docs/${m.minutesDocId}`} variant="primary" size="sm">Open minutes</LinkButton>
                : !m.minutesDocId && canEdit ? <ActionButton action={createMeetingDoc.bind(null, id, 'minutes')} variant="primary" size="sm">Start minutes</ActionButton> : null}
            </div>
          </Card>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Card>
              <CardHeader title="Decisions" icon={<Gavel />} action={canEdit ? <Link href={`/decisions?new=1`} className="text-xs text-primary hover:underline">Record</Link> : undefined} />
              <ul className="px-3 pb-3">{d.decisions.length === 0 ? <li className="px-2 pb-2 text-sm text-muted">No decisions linked.</li> : d.decisions.map((x) => <li key={x.id}><Link href={`/decisions/${x.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2"><span className="flex-1 truncate">{x.title}</span><Badge tone={DECISION_STATUS[x.decisionStatus]?.tone}>{DECISION_STATUS[x.decisionStatus]?.label}</Badge></Link></li>)}</ul>
            </Card>
            <Card>
              <CardHeader title="Follow-up actions" icon={<ListChecks />} action={r.level >= 2 && !u.isGuest ? <NewTaskButton label="Add" groups={u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }))} defaultGroup={r.ownerGroupId} statuses={settings.task_statuses.items} priorities={settings.task_priorities.items} projects={[]} origin={{ id }} /> : undefined} />
              <ul className="px-3 pb-3">{d.tasks.length === 0 ? <li className="px-2 pb-2 text-sm text-muted">No follow-up tasks yet.</li> : d.tasks.map((t) => <li key={t.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2"><TaskStatusDot id={t.id} status={t.taskStatus} color={settings.task_statuses.items.find((s) => s.key === t.taskStatus)?.color ?? '#999'} canEdit={t.level >= 3} /><Link href={`/tasks/${t.id}`} className="flex-1 truncate text-sm hover:underline">{t.title}</Link><span className="text-xs text-muted">{t.responsibleName}</span></li>)}</ul>
            </Card>
          </div>
          <Card><CardHeader title="Discussion" /><div className="px-5 pb-5"><CommentsPanel resourceId={id} comments={ctx.comments} canComment={r.level >= 2} userId={u.id} canResolveAll={canEdit} /></div></Card>
        </div>
        <aside className="space-y-5">
          <Card>
            <CardHeader title="Participants" icon={<Users />} action={canEdit ? (
              <Dialog title="Invite people" trigger={<button className="text-xs text-primary hover:underline">Invite</button>}>
                <ActionForm action={addParticipantsAction.bind(null, id)} className="space-y-3"><PeoplePicker name="participants" guests /><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="optional" />Optional attendance</label><div className="flex justify-end"><SubmitButton>Invite</SubmitButton></div></ActionForm>
              </Dialog>) : undefined} />
            <ul className="space-y-0.5 px-3 pb-3">
              {d.people.map((p) => (
                <li key={p.userId} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm">
                  <span className="relative"><Avatar id={p.userId} name={p.name} size={26} /><span className={cn('absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-surface', p.rsvp === 'yes' ? 'bg-success' : p.rsvp === 'no' ? 'bg-danger' : p.rsvp === 'maybe' ? 'bg-ochre' : 'bg-line-strong')} /></span>
                  <Link href={`/people/${p.userId}`} className="min-w-0 flex-1 truncate text-ink hover:underline">{p.name}</Link>
                  {p.role === 'organiser' && <Badge tone="primary">Organiser</Badge>}{p.role === 'optional' && <Badge>Optional</Badge>}{p.isGuest && <Badge tone="ochre">Guest</Badge>}
                  {canEdit && (past || m.meetingStatus === 'held') && <AttendanceToggle meetingId={id} userId={p.userId} attended={p.attended} />}
                </li>
              ))}
            </ul>
          </Card>
          <Card><CardHeader title="Materials & links" /><div className="px-4 pb-4"><LinksPanel id={id} canEdit={canEdit} links={ctx.links} /></div></Card>
          <Card><CardHeader title="Activity" icon={<CalendarDays />} /><div className="px-2 pb-3"><ActivityFeed items={ctx.activity} tz={tz} /></div></Card>
        </aside>
      </div>
    </div>
  );
}
