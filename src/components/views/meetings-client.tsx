'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Plus, X, ChevronUp, ChevronDown, Trash, Check, HelpCircle, Clock, Pencil, CalendarCheck2, Copy, RefreshCw } from 'lucide-react';
import { ActionForm, Dialog, SubmitButton, ActionButton, useToast } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { Field, Input, Select, Textarea, Checkbox, Avatar, Badge, btn } from '@/components/ui';
import { useRealtime } from '@/components/shell/realtime';
import { createMeeting, rsvp, voteTimes, chooseTime, addAgendaItem, updateAgendaItem, moveAgendaItem, deleteAgendaItem, setAttendance, resetCalendarFeed, disableCalendarFeed, updateMeeting } from '@/app/(app)/meetings/actions';
import { MEETING_TYPES } from '@/lib/labels';
import { COMMON_TIMEZONES } from '@/lib/time';
import { cn } from '@/lib/utils';

const pad = (n: number) => String(n).padStart(2, '0');
const localInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function NewMeetingButton({ groups, defaultGroup, tz, openInitially, defaultDate }: { groups: { id: string; code: string; name: string }[]; defaultGroup: string | null; tz: string; openInitially?: boolean; defaultDate?: string }) {
  const [open, setOpen] = useState(!!openInitially);
  const [poll, setPoll] = useState(false);
  const base = defaultDate ? new Date(defaultDate + 'T10:00') : (() => { const d = new Date(); d.setDate(d.getDate() + 7); d.setHours(10, 0, 0, 0); return d; })();
  const [start, setStart] = useState(localInput(base));
  const [end, setEnd] = useState(localInput(new Date(+base + 3600e3)));
  const [options, setOptions] = useState<{ s: string; e: string }[]>([0, 1, 2].map((i) => { const d = new Date(+base + i * 864e5); return { s: localInput(d), e: localInput(new Date(+d + 3600e3)) }; }));
  const [group, setGroup] = useState(defaultGroup ?? groups[0]?.id ?? '');
  return (
    <Dialog open={open} onOpenChange={setOpen} wide title="New meeting" description="Times are entered in the meeting’s time zone and shown to each person in their own."
      trigger={<button className={btn('primary', 'sm')}><Plus className="h-4 w-4" />New meeting</button>}>
      <ActionForm action={createMeeting} className="space-y-3">
        <Field label="Title" required><Input name="title" required autoFocus placeholder="e.g. WG1 monthly meeting" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Type"><Select name="meeting_type" defaultValue={groups.find((g) => g.id === group)?.code === 'MC' ? 'mc' : 'wg'}>{Object.entries(MEETING_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Group"><Select name="group_id" value={group} onChange={(e) => setGroup(e.target.value)}>{groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}<option value="">No group (private)</option></Select></Field>
          <Field label="Time zone"><Select name="timezone" defaultValue={tz}>{[...new Set([tz, ...COMMON_TIMEZONES])].map((z) => <option key={z} value={z}>{z.replace('_', ' ')}</option>)}</Select></Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="find_time" checked={poll} onChange={(e) => setPoll(e.target.checked)} />Find a time with an availability poll</label>
        {!poll ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Starts"><Input type="datetime-local" name="starts_at" value={start} onChange={(e) => { setStart(e.target.value); const s = new Date(e.target.value); if (!Number.isNaN(+s)) setEnd(localInput(new Date(+s + 3600e3))); }} required /></Field>
            <Field label="Ends"><Input type="datetime-local" name="ends_at" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
          </div>
        ) : (
          <div className="space-y-2 rounded-xl border border-ochre/40 bg-ochre/5 p-3">
            <p className="text-xs text-muted">Offer a few possible times. Participants mark yes / maybe / no, then you confirm the best one.</p>
            {options.map((o, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input type="datetime-local" name="option_start" value={o.s} onChange={(e) => setOptions(options.map((x, j) => j === i ? { s: e.target.value, e: localInput(new Date(+new Date(e.target.value) + 3600e3)) } : x))} className="h-8" aria-label={`Option ${i + 1} start`} />
                <span className="text-muted">→</span>
                <Input type="datetime-local" name="option_end" value={o.e} onChange={(e) => setOptions(options.map((x, j) => j === i ? { ...x, e: e.target.value } : x))} className="h-8" aria-label={`Option ${i + 1} end`} />
                {options.length > 2 && <button type="button" onClick={() => setOptions(options.filter((_, j) => j !== i))} className="text-muted hover:text-danger" aria-label="Remove option"><X className="h-4 w-4" /></button>}
              </div>
            ))}
            <button type="button" onClick={() => { const l = options[options.length - 1]; const d = new Date(+new Date(l.s) + 864e5); setOptions([...options, { s: localInput(d), e: localInput(new Date(+d + 3600e3)) }]); }} className="text-xs font-medium text-primary">+ Add a time</button>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Video link"><Input name="video_url" type="url" placeholder="https://…" /></Field>
          <Field label="Location"><Input name="location" placeholder="Room, city or “Online”" /></Field>
        </div>
        <Field label="Description"><Textarea name="description" className="min-h-14" placeholder="Purpose, expected preparation…" /></Field>
        <Field label="Participants"><PeoplePicker name="participants" guests /></Field>
        {group && <Checkbox name="invite_group" defaultChecked label="Invite all members of the group" />}
        <input type="hidden" name="visibility" value={group ? 'group' : 'private'} />
        <div className="flex justify-end"><SubmitButton>{poll ? 'Create and ask for availability' : 'Schedule meeting'}</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

export function RsvpButtons({ id, current }: { id: string; current: string | null }) {
  const [v, setV] = useState(current);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const router = useRouter();
  const opts: [('yes' | 'maybe' | 'no'), string, string][] = [['yes', 'Going', 'bg-success'], ['maybe', 'Maybe', 'bg-ochre'], ['no', 'Can’t make it', 'bg-danger']];
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Your reply">
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
      {opts.map(([k, l, c]) => (
        <button key={k} role="radio" aria-checked={v === k} disabled={pending} onClick={() => start(async () => {
          setError('');
          const result = await rsvp(id, k);
          if (!result.ok) return setError(result.error);
          setV(k);
          router.refresh();
        })}
          className={cn('flex items-center gap-1.5 rounded-sm border px-3 py-1.5 text-sm transition', v === k ? 'border-transparent bg-ink text-bg shadow-sm' : 'border-line text-ink-2 hover:border-line-strong')}>
          <span className={cn('h-2 w-2 rounded-full', c)} />{l}
        </button>
      ))}
    </div>
  );
}

type Opt = { id: string; startsAt: string; endsAt: string; votes: { userId: string; name: string; availability: string }[] };

export function AvailabilityPoll({ meetingId, options, me, canChoose, tz }: { meetingId: string; options: Opt[]; me: string; canChoose: boolean; tz: string }) {
  const init = Object.fromEntries(options.map((o) => [o.id, (o.votes.find((v) => v.userId === me)?.availability ?? '') as string]));
  const [mine, setMine] = useState<Record<string, string>>(init);
  const [, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  useRealtime((e) => { if (e.t === 'meeting' && e.r === meetingId) router.refresh(); }, [meetingId]);
  const people = new Map<string, string>(); options.forEach((o) => o.votes.forEach((v) => people.set(v.userId, v.name)));
  const score = (o: Opt) => o.votes.reduce((s, v) => s + (v.availability === 'yes' ? 2 : v.availability === 'maybe' ? 1 : 0), 0);
  const best = Math.max(0, ...options.map(score));
  const fmt = (s: string, o: Intl.DateTimeFormatOptions) => new Date(s).toLocaleString(undefined, { timeZone: tz, ...o });
  const cycle = (v: string) => (v === 'yes' ? 'maybe' : v === 'maybe' ? 'no' : 'yes');
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-1 text-sm">
          <thead>
            <tr><th className="w-40" />{options.map((o) => (
              <th key={o.id} className={cn('min-w-24 rounded-xl px-2 py-2 text-center font-normal', score(o) === best && best > 0 ? 'bg-success/10 ring-1 ring-success/40' : 'bg-surface-2')}>
                <div className="text-[11px] text-muted">{fmt(o.startsAt, { weekday: 'short' })}</div>
                <div className="font-display text-lg text-ink">{fmt(o.startsAt, { day: 'numeric', month: 'short' })}</div>
                <div className="text-xs text-ink-2">{fmt(o.startsAt, { hour: '2-digit', minute: '2-digit' })}–{fmt(o.endsAt, { hour: '2-digit', minute: '2-digit' })}</div>
              </th>))}</tr>
          </thead>
          <tbody>
            <tr>
              <td className="pr-2 text-xs font-medium text-ink">You <span className="font-normal text-muted">(click to change)</span></td>
              {options.map((o) => {
                const v = mine[o.id];
                return <td key={o.id} className="text-center"><button onClick={() => setMine({ ...mine, [o.id]: cycle(v) })} aria-label={`Your availability: ${v || 'not set'}`}
                  className={cn('mx-auto grid h-9 w-full place-items-center rounded-lg border text-xs font-medium transition', v === 'yes' ? 'border-success bg-success/15 text-success' : v === 'maybe' ? 'border-ochre bg-ochre/15 text-ochre' : v === 'no' ? 'border-danger/40 bg-danger/10 text-danger' : 'border-dashed border-line-strong text-muted')}>
                  {v === 'yes' ? <Check className="h-4 w-4" /> : v === 'maybe' ? <HelpCircle className="h-4 w-4" /> : v === 'no' ? <X className="h-4 w-4" /> : '—'}</button></td>;
              })}
            </tr>
            {[...people.entries()].filter(([id]) => id !== me).map(([id, name]) => (
              <tr key={id}>
                <td className="truncate pr-2 text-xs text-ink-2"><span className="flex items-center gap-1.5"><Avatar id={id} name={name} size={18} />{name}</span></td>
                {options.map((o) => { const a = o.votes.find((v) => v.userId === id)?.availability; return <td key={o.id} className="text-center"><span className={cn('mx-auto grid h-7 place-items-center rounded-md text-xs', a === 'yes' ? 'bg-success/15 text-success' : a === 'maybe' ? 'bg-ochre/15 text-ochre' : a === 'no' ? 'bg-danger/10 text-danger' : 'text-muted')}>{a === 'yes' ? <Check className="h-3.5 w-3.5" /> : a === 'maybe' ? '?' : a === 'no' ? <X className="h-3.5 w-3.5" /> : '·'}</span></td>; })}
              </tr>
            ))}
            {canChoose && <tr><td />{options.map((o) => <td key={o.id} className="pt-1 text-center"><button onClick={() => { if (confirm('Confirm this time and notify participants?')) start(async () => { const r = await chooseTime(meetingId, o.id); if (!r.ok) toast('error', r.error); router.refresh(); }); }} className={btn(score(o) === best && best > 0 ? 'primary' : 'secondary', 'xs', 'w-full')}><CalendarCheck2 className="h-3.5 w-3.5" />Choose</button></td>)}</tr>}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end"><button className={btn('primary', 'sm')} onClick={() => start(async () => { const r = await voteTimes(meetingId, mine as Record<string, 'yes' | 'maybe' | 'no'>); toast(r.ok ? 'success' : 'error', r.ok ? 'Availability saved' : r.error); router.refresh(); })}>Save my availability</button></div>
    </div>
  );
}

type Item = { id: string; title: string; notes: string | null; ownerId: string | null; ownerName: string | null; durationMinutes: number | null; outcome: string | null; sourceId: string | null; sourceKind: string | null; sourceTitle: string | null };

export function AgendaEditor({ meetingId, items, canEdit, startsAt, tz }: { meetingId: string; items: Item[]; canEdit: boolean; startsAt: string | null; tz: string }) {
  const [, start] = useTransition();
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  let t = startsAt ? new Date(startsAt).getTime() : null;
  const total = items.reduce((s, i) => s + (i.durationMinutes ?? 0), 0);
  return (
    <div>
      {items.length === 0 && <p className="px-1 pb-2 text-sm text-muted">No agenda items yet.{canEdit && ' Add the first one below, or turn a discussion message into an agenda item.'}</p>}
      <ol className="space-y-1.5">
        {items.map((it, i) => {
          const at = t; if (t != null) t += (it.durationMinutes ?? 0) * 60000;
          return (
            <li key={it.id} className="group rounded-xl border border-line bg-surface px-3 py-2.5 transition hover:border-line-strong">
              {editing === it.id ? (
                <ActionForm action={updateAgendaItem.bind(null, it.id)} onSuccess={() => setEditing(null)} className="space-y-2">
                  <Input name="title" defaultValue={it.title} required />
                  <Textarea name="notes" defaultValue={it.notes ?? ''} placeholder="Notes / background" className="min-h-14" />
                  <div className="flex gap-2"><Input name="duration_minutes" type="number" min={0} max={600} defaultValue={it.durationMinutes ?? ''} placeholder="Minutes" className="w-28" /><Input name="outcome" defaultValue={it.outcome ?? ''} placeholder="Outcome (after the meeting)" /></div>
                  <div className="flex justify-end gap-2"><button type="button" className={btn('ghost', 'sm')} onClick={() => setEditing(null)}>Cancel</button><SubmitButton size="sm">Save</SubmitButton></div>
                </ActionForm>
              ) : (
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-medium text-primary">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2"><span className="font-medium text-ink">{it.title}</span>
                      {it.ownerName && <span className="text-xs text-muted">· {it.ownerName}</span>}
                      {it.durationMinutes ? <span className="flex items-center gap-0.5 text-xs text-muted"><Clock className="h-3 w-3" />{it.durationMinutes} min{at != null && ` · ${new Date(at).toLocaleTimeString(undefined, { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false })}`}</span> : null}</div>
                    {it.notes && <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap text-sm text-ink-2">{it.notes.replace(/\*\*/g, '')}</p>}
                    {it.outcome && <p className="mt-1 text-sm"><Badge tone="success">Outcome</Badge> <span className="text-ink-2">{it.outcome}</span></p>}
                    {it.sourceId && <Link href={it.sourceKind === 'channel' ? `/messages/${it.sourceId}` : `/r/${it.sourceId}`} className="mt-1 inline-block text-xs text-primary hover:underline">From: {it.sourceTitle}</Link>}
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                      <button onClick={() => start(async () => { await moveAgendaItem(it.id, -1); router.refresh(); })} disabled={i === 0} className="rounded p-1 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move up"><ChevronUp className="h-4 w-4" /></button>
                      <button onClick={() => start(async () => { await moveAgendaItem(it.id, 1); router.refresh(); })} disabled={i === items.length - 1} className="rounded p-1 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move down"><ChevronDown className="h-4 w-4" /></button>
                      <button onClick={() => setEditing(it.id)} className="rounded p-1 text-muted hover:bg-surface-2" aria-label="Edit item"><Pencil className="h-3.5 w-3.5" /></button>
                      <button onClick={() => { if (confirm('Remove this agenda item?')) start(async () => { await deleteAgendaItem(it.id); router.refresh(); }); }} className="rounded p-1 text-muted hover:bg-surface-2 hover:text-danger" aria-label="Remove item"><Trash className="h-3.5 w-3.5" /></button>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {total > 0 && <p className="mt-2 text-xs text-muted">Planned duration: {Math.floor(total / 60) ? `${Math.floor(total / 60)} h ` : ''}{total % 60 ? `${total % 60} min` : ''}</p>}
      {canEdit && (adding ? (
        <ActionForm action={addAgendaItem.bind(null, meetingId)} resetOnSuccess onSuccess={() => setAdding(false)} className="mt-3 space-y-2 rounded-xl border border-dashed border-primary/40 p-3 animate-rise">
          <Input name="title" required autoFocus placeholder="Agenda item" />
          <Textarea name="notes" placeholder="Notes (optional)" className="min-h-12" />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_8rem]"><PeoplePicker name="owner_id" single placeholder="Who leads it?" /><Input name="duration_minutes" type="number" min={0} max={600} placeholder="Minutes" /></div>
          <div className="flex justify-end gap-2"><button type="button" className={btn('ghost', 'sm')} onClick={() => setAdding(false)}>Cancel</button><SubmitButton size="sm">Add item</SubmitButton></div>
        </ActionForm>
      ) : <button onClick={() => setAdding(true)} className={cn(btn('ghost', 'sm'), 'mt-2')}><Plus className="h-4 w-4" />Add agenda item</button>)}
    </div>
  );
}

export function AttendanceToggle({ meetingId, userId, attended }: { meetingId: string; userId: string; attended: boolean | null }) {
  const [v, setV] = useState(attended);
  const [, start] = useTransition();
  return (
    <button onClick={() => { const n = !v; setV(n); start(async () => { await setAttendance(meetingId, userId, n); }); }} aria-pressed={!!v}
      className={cn('rounded-md border px-1.5 py-0.5 text-[11px] transition', v ? 'border-success/40 bg-success/10 text-success' : 'border-line text-muted hover:text-ink')}>{v ? 'Attended' : 'Mark attended'}</button>
  );
}

export function EditMeetingTime({ id, startsAt, endsAt, tz, location, videoUrl }: { id: string; startsAt: string | null; endsAt: string | null; tz: string; location: string | null; videoUrl: string | null }) {
  const toLocal = (s: string | null) => { if (!s) return ''; const d = new Date(s); const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
  return (
    <Dialog title="Change time or place" description={`Times are in ${tz}. Participants are notified if the time changes.`} trigger={<button className={btn('ghost', 'sm')}><Pencil className="h-3.5 w-3.5" />Edit</button>}>
      <ActionForm action={updateMeeting.bind(null, id)} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Field label="Starts"><Input type="datetime-local" name="starts_at" defaultValue={toLocal(startsAt)} /></Field><Field label="Ends"><Input type="datetime-local" name="ends_at" defaultValue={toLocal(endsAt)} /></Field></div>
        <Field label="Location"><Input name="location" defaultValue={location ?? ''} /></Field>
        <Field label="Video link"><Input name="video_url" type="url" defaultValue={videoUrl ?? ''} /></Field>
        <input type="hidden" name="timezone" value={tz} />
        <div className="flex justify-end"><SubmitButton>Save</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

export function CalendarFeed({ enabled }: { enabled: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const toast = useToast();
  const [, start] = useTransition();
  return (
    <div className="space-y-2 text-sm">
      <p className="text-muted">Subscribe from Outlook, Google Calendar or Apple Calendar. The link is private: anyone who has it can see your meeting titles and times.</p>
      {url && <div className="flex gap-2"><Input readOnly value={location.origin + url} className="h-8 font-mono text-xs" onFocus={(e) => e.target.select()} /><button className={btn('secondary', 'sm')} onClick={() => { navigator.clipboard.writeText(location.origin + url); toast('success', 'Copied'); }}><Copy className="h-3.5 w-3.5" /></button></div>}
      <div className="flex flex-wrap gap-2">
        <button className={btn('secondary', 'sm')} onClick={() => start(async () => { const r = await resetCalendarFeed(); if (r.ok) setUrl((r.data as { url: string }).url); })}><RefreshCw className="h-3.5 w-3.5" />{enabled ? 'Create a new link (revokes the old one)' : 'Create my calendar link'}</button>
        {enabled && <ActionButton action={disableCalendarFeed} variant="danger-ghost" confirm="Disable your calendar link?">Disable</ActionButton>}
      </div>
    </div>
  );
}
