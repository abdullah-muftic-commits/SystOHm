'use client';
import { fmtDateTime, fmtTime } from '@/lib/time';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  SmilePlus, MessageSquareReply, Pin, Ellipsis, Pencil, Trash, CircleQuestionMark, CircleCheck, ListChecks, Gavel, FileText, CalendarPlus,
  Link as LinkIcon, Paperclip, ChartColumn, SendHorizontal, X, Loader2, ArrowDown, Bell, BellOff, Hash, Users, Lock, Globe, Search, ArrowRightLeft,
} from 'lucide-react';
import { Avatar, Badge, btn, Input, Notice } from '@/components/ui';
import { Menu, MenuItem, MenuLabel, MenuSeparator, Pop, Dialog, Tip, useToast } from '@/components/ui-client';
import { useRealtime } from '@/components/shell/realtime';
import { NewTaskButton } from '@/components/views/tasks-client';
import { MentionTextarea } from './mention-input';
import { RichText, plainMentions } from './rich';
import { KindIcon } from '@/components/items';
import { cn, formatBytes, resourceHref } from '@/lib/utils';
import {
  sendMessage, editMessage, deleteMessage, toggleReaction, togglePin, setAnswered, markAsQuestion, votePoll, saveDraft, markRead,
  convertToDecision, convertToDocument, convertToAgendaItem, meetingsForAgenda, setMuted,
} from '@/app/(app)/messages/actions';

export type Msg = {
  id: string; channelId: string; threadRootId: string | null; authorId: string | null; authorName: string; body: string; isQuestion: boolean;
  answeredAt: string | null; pinned: boolean; createdAt: string; editedAt: string | null; deletedAt: string | null; replyCount: number; lastReplyAt: string | null;
  replyPeople: { id: string; name: string }[] | null; reactions: { emoji: string; count: number; mine: boolean; names: string[] }[];
  attachments: { id: string; kind: string; title: string; mime: string | null; size: number | null }[];
  poll: { id: string; question: string; options: string[]; multiple: boolean; anonymous: boolean; closesAt: string | null; votes: number[]; myVotes: number[]; voters: number } | null;
  convertedTo: { id: string; kind: string; title: string } | null;
};
export type ChannelInfo = {
  id: string; title: string; type: string; topic: string | null; groupId: string | null; groupCode: string | null; groupColor: string | null; visibility: string;
  level: number; archived: boolean; muted: boolean; people: { id: string; name: string }[]; lastReadAt: string | null; requestId: string | null;
};
type TaskCtx = { groups: { id: string; code: string; name: string }[]; statuses: { key: string; label: string; color: string }[]; priorities: { key: string; label: string }[] };

const QUICK = ['👍', '✅', '🎉', '👀', '🙏', '❤️', '💡', '😄'];

// Use the same locale and profile zone during server rendering and hydration.
const dayKey = (value: string | Date, tz: string) => fmtDateTime(value, tz, 'yyyy-MM-dd');
function dayLabel(d: Date, tz: string) {
  const key = dayKey(d, tz);
  const today = dayKey(new Date(), tz);
  if (key === today) return 'Today';
  if (Date.parse(today) - Date.parse(key) === 86_400_000) return 'Yesterday';
  return fmtDateTime(d, tz, key.slice(0, 4) === today.slice(0, 4) ? 'EEEE d MMMM' : 'EEEE d MMMM yyyy');
}

export function ChannelHeader({ ch, pinnedCount, openQuestions, filter }: { ch: ChannelInfo; pinnedCount: number; openQuestions: number; filter: string | null }) {
  const [, start] = useTransition();
  const router = useRouter();
  const isDm = ch.type === 'dm' || ch.type === 'group_dm';
  const Icon = isDm ? Users : ch.visibility === 'private' || ch.visibility === 'project' ? Lock : ch.type === 'hub' || ch.visibility === 'action' ? Globe : Hash;
  const base = `/messages/${ch.id}`;
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-surface/80 px-4 py-3 backdrop-blur sm:px-5">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {isDm && ch.people.length ? <div className="flex -space-x-2">{ch.people.slice(0, 3).map((p) => <Avatar key={p.id} id={p.id} name={p.name} size={30} ring />)}</div>
          : <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-white shadow-sm" style={{ background: ch.groupColor ?? 'var(--primary)' }}><Icon className="h-4 w-4" /></span>}
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 truncate font-display text-lg font-semibold text-ink">
            {isDm ? ch.people.map((p) => p.name).join(', ') || 'Just you' : <>{ch.type !== 'request' && <span className="text-muted">#</span>}{ch.title}</>}
            {ch.groupCode && <span className="rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white" style={{ background: ch.groupColor ?? undefined }}>{ch.groupCode}</span>}
            {ch.archived && <Badge tone="danger">Archived</Badge>}
          </h1>
          {ch.topic && <p className="truncate text-xs text-muted">{ch.topic}</p>}
          {isDm && <p className="text-xs text-muted">Private conversation — only the people in it can read it.</p>}
        </div>
      </div>
      <nav className="flex items-center gap-1 text-xs" aria-label="Channel views">
        <Link href={base} className={cn('rounded-lg px-2.5 py-1.5', !filter ? 'bg-surface-2 font-medium text-ink' : 'text-muted hover:text-ink')}>Messages</Link>
        <Link href={`${base}?filter=pinned`} className={cn('flex items-center gap-1 rounded-lg px-2.5 py-1.5', filter === 'pinned' ? 'bg-surface-2 font-medium text-ink' : 'text-muted hover:text-ink')}><Pin className="h-3.5 w-3.5" />Pinned{pinnedCount > 0 && <span className="text-muted">{pinnedCount}</span>}</Link>
        <Link href={`${base}?filter=questions`} className={cn('flex items-center gap-1 rounded-lg px-2.5 py-1.5', filter === 'questions' ? 'bg-surface-2 font-medium text-ink' : 'text-muted hover:text-ink')}>
          <CircleQuestionMark className="h-3.5 w-3.5" /><span className="whitespace-nowrap">Questions</span>{openQuestions > 0 && <span className="grid h-4 min-w-4 place-items-center rounded-full bg-ochre px-1 text-[10px] font-semibold text-white">{openQuestions}</span>}
        </Link>
        <form action={base} className="relative ml-1 hidden xl:block">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input name="q" placeholder="Search here" className="h-8 w-36 rounded-lg border border-line bg-surface pl-7 pr-2 text-xs outline-none transition-all focus:w-52 focus:border-primary" />
        </form>
        <Tip content={ch.muted ? 'Unmute notifications' : 'Mute notifications'}>
          <button className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label={ch.muted ? 'Unmute' : 'Mute'} onClick={() => start(async () => { await setMuted(ch.id, !ch.muted); router.refresh(); })}>
            {ch.muted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
          </button>
        </Tip>
        {ch.requestId && <Link href={`/hub/requests/${ch.requestId}`} className={btn('secondary', 'sm')}><ArrowRightLeft className="h-3.5 w-3.5" />Request</Link>}
      </nav>
    </header>
  );
}

export function ChatView({ ch, messages, me, draft, task, filter, highlightQuery }: {
  ch: ChannelInfo; messages: Msg[]; me: { id: string; name: string; timezone: string }; draft: string; task: TaskCtx; filter: string | null; highlightQuery?: string | null;
}) {
  const router = useRouter();
  const scroller = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [pending, setPending] = useState<{ key: string; body: string }[]>([]);
  const [newCount, setNewCount] = useState(0);
  const lastLen = useRef(messages.length);
  const refreshT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canPost = ch.level >= 2 && !ch.archived;

  const refresh = useCallback(() => {
    if (refreshT.current) return;
    refreshT.current = setTimeout(() => { refreshT.current = null; router.refresh(); }, 150);
  }, [router]);
  useRealtime((e) => { if (e.t === 'msg' && e.c === ch.id) refresh(); }, [ch.id, refresh]);

  // Keep the view pinned to the newest message unless the reader scrolled up.
  useLayoutEffect(() => {
    const el = scroller.current; if (!el) return;
    if (atBottom || lastLen.current === 0) el.scrollTop = el.scrollHeight;
    else if (messages.length > lastLen.current) setNewCount((n) => n + messages.length - lastLen.current);
    lastLen.current = messages.length;
    setPending((p) => p.filter((x) => !messages.some((m) => m.authorId === me.id && m.body === x.body)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    const target = hash ? document.getElementById(hash.slice(1)) : null;
    if (target) { target.scrollIntoView({ block: 'center' }); target.classList.add('flash'); } else el.scrollTop = el.scrollHeight;
    markRead(ch.id);
  }, [ch.id]);
  useEffect(() => { if (atBottom && document.visibilityState === 'visible') { setNewCount(0); markRead(ch.id); } }, [messages.length, atBottom, ch.id]);

  const lastRead = ch.lastReadAt ? new Date(ch.lastReadAt).getTime() : null;
  const firstUnread = useMemo(() => lastRead ? messages.find((m) => new Date(m.createdAt).getTime() > lastRead && m.authorId !== me.id)?.id : undefined,
    // only compute once per channel visit
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ch.id]);

  const items: React.ReactNode[] = [];
  let prev: Msg | null = null;
  for (const m of messages) {
    const d = new Date(m.createdAt);
    if (!prev || dayKey(prev.createdAt, me.timezone) !== dayKey(d, me.timezone))
      items.push(<div key={`d-${m.id}`} className="sticky top-0 z-10 my-3 flex justify-center"><span className="rounded-full border border-line bg-surface/90 px-3 py-0.5 text-[11px] font-medium text-muted shadow-sm backdrop-blur">{dayLabel(d, me.timezone)}</span></div>);
    if (m.id === firstUnread) items.push(<div key="unread" className="my-2 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-accent"><span className="h-px flex-1 bg-accent/40" />New<span className="h-px flex-1 bg-accent/40" /></div>);
    const compact = !!prev && !filter && prev.authorId === m.authorId && !prev.deletedAt && d.getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000
      && dayKey(prev.createdAt, me.timezone) === dayKey(d, me.timezone) && !prev.poll && m.id !== firstUnread;
    items.push(<MessageItem key={m.id} m={m} me={me} ch={ch} compact={compact} task={task} highlight={highlightQuery} />);
    prev = m;
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; const b = el.scrollHeight - el.scrollTop - el.clientHeight < 80; setAtBottom(b); if (b) setNewCount(0); }}
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 sm:px-4" role="log" aria-live="polite" aria-label="Messages">
        {messages.length === 0 && pending.length === 0 && (
          <div className="mx-auto mt-16 max-w-sm text-center animate-rise">
            <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-sm border border-line bg-surface-2 text-primary"><Hash className="h-6 w-6" /></div>
            <h2 className="font-display text-lg font-semibold text-ink">{filter === 'pinned' ? 'Nothing pinned yet' : filter === 'questions' ? 'No open questions' : highlightQuery ? 'No messages match' : 'Start the conversation'}</h2>
            <p className="mt-1 text-sm text-muted">{filter ? 'Pin important messages so they are easy to find later.' : 'Messages here are visible to everyone who can see this channel.'}</p>
          </div>
        )}
        {items}
        {pending.map((p) => (
          <div key={p.key} className="flex gap-3 rounded-xl px-3 py-1.5 opacity-60">
            <div className="w-9 shrink-0" /><p className="whitespace-pre-wrap break-words text-sm text-ink-2">{plainMentions(p.body)} <Loader2 className="inline h-3 w-3 animate-spin" /></p>
          </div>
        ))}
      </div>
      {newCount > 0 && !atBottom && (
        <button onClick={() => { const el = scroller.current!; el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); }}
          className="absolute bottom-24 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-fg shadow-lift animate-pop">
          <ArrowDown className="h-3.5 w-3.5" />{newCount} new message{newCount > 1 ? 's' : ''}
        </button>
      )}
      {canPost && !filter ? (
        <Composer channelId={ch.id} threadRootId={null} initial={draft} placeholder={ch.type === 'dm' || ch.type === 'group_dm' ? `Message ${ch.people.map((p) => p.name.split(' ')[0]).join(', ')}` : `Message #${ch.title}`}
          onSending={(body) => { setPending((p) => [...p, { key: crypto.randomUUID(), body }]); setAtBottom(true); }} onSent={refresh} allowPoll allowQuestion />
      ) : !canPost ? (
        <div className="border-t border-line px-5 py-3 text-center text-sm text-muted">{ch.archived ? 'This channel is archived and read-only.' : 'You can read this channel but not post in it.'}</div>
      ) : null}
    </div>
  );
}

function MessageItem({ m, me, ch, compact, task, inThread, highlight }: { m: Msg; me: { id: string; name: string; timezone: string }; ch: ChannelInfo; compact: boolean; task: TaskCtx; inThread?: boolean; highlight?: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(m.body);
  const [taskOpen, setTaskOpen] = useState(false);
  const [agendaOpen, setAgendaOpen] = useState(false);
  const mine = m.authorId === me.id;
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const r = await fn(); if (!r.ok) toast('error', r.error ?? 'Something went wrong'); router.refresh(); });
  if (m.deletedAt) return (
    <div id={`m-${m.id}`} className="flex gap-3 px-3 py-1 text-sm italic text-muted"><div className="w-9 shrink-0" />This message was deleted.{m.replyCount > 0 && !inThread && <Link href={`?thread=${m.id}`} className="not-italic text-primary">{m.replyCount} replies</Link>}</div>
  );
  const isRoot = !m.threadRootId;
  const threadHref = `/messages/${ch.id}?thread=${m.id}`;
  return (
    <div id={`m-${m.id}`} className={cn('group relative flex gap-3 rounded-xl px-3 transition-colors hover:bg-surface-2/70', compact ? 'py-0.5' : 'mt-2 py-1.5',
      m.pinned && 'bg-ochre/[0.07]', m.isQuestion && !m.answeredAt && 'border-l-2 border-ochre')}>
      <div className="w-9 shrink-0">
        {compact ? <span className="invisible block pt-1 text-right text-[10px] text-muted group-hover:visible">{fmtTime(m.createdAt, me.timezone)}</span>
          : m.authorId ? <Link href={`/people/${m.authorId}`} tabIndex={-1}><Avatar id={m.authorId} name={m.authorName} size={36} /></Link> : <Avatar name="?" size={36} />}
      </div>
      <div className="min-w-0 flex-1">
        {!compact && (
          <div className="flex flex-wrap items-baseline gap-x-2">
            <Link href={`/people/${m.authorId}`} className="text-sm font-semibold text-ink hover:underline">{m.authorName}</Link>
            <time className="text-[11px] text-muted" dateTime={m.createdAt} title={fmtDateTime(m.createdAt, me.timezone)}>{fmtTime(m.createdAt, me.timezone)}</time>
            {m.pinned && <span className="flex items-center gap-0.5 text-[11px] font-medium text-ochre"><Pin className="h-3 w-3" />Pinned</span>}
          </div>
        )}
        {m.isQuestion && isRoot && (
          <div className="mb-0.5 mt-0.5 flex items-center gap-1.5">
            {m.answeredAt ? <Badge tone="success"><CircleCheck className="h-3 w-3" />Answered</Badge> : <Badge tone="ochre"><CircleQuestionMark className="h-3 w-3" />Question — awaiting an answer</Badge>}
          </div>
        )}
        {editing ? (
          <div className="mt-1 rounded-xl border border-primary/50 bg-surface p-2 shadow-sm">
            <MentionTextarea value={text} onValueChange={setText} autoFocus onSubmit={() => { act(() => editMessage(m.id, text)); setEditing(false); }}
              onKeyDown={(e) => { if (e.key === 'Escape') { setEditing(false); setText(m.body); } }} aria-label="Edit message" />
            <div className="mt-1 flex justify-end gap-2 text-xs"><span className="mr-auto text-muted">Enter to save · Esc to cancel</span>
              <button className={btn('ghost', 'sm')} onClick={() => { setEditing(false); setText(m.body); }}>Cancel</button>
              <button className={btn('primary', 'sm')} onClick={() => { act(() => editMessage(m.id, text)); setEditing(false); }}>Save</button></div>
          </div>
        ) : m.body && !(m.poll && m.body === `📊 ${m.poll.question}`) && (
          <div className="whitespace-pre-wrap break-words text-[14.5px] leading-relaxed text-ink-2">
            {highlight ? <Highlighted text={plainMentions(m.body)} q={highlight} /> : <RichText text={m.body} />}
            {m.editedAt && <span className="ml-1 text-[11px] text-muted" title={fmtDateTime(m.editedAt, me.timezone)}>(edited)</span>}
          </div>
        )}
        {m.poll && <PollCard tz={me.timezone} poll={m.poll} canVote={ch.level >= 2 && !ch.archived} />}
        {m.attachments.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-2">
            {m.attachments.map((a) => a.mime?.startsWith('image/') ? (
              <Link key={a.id} href={`/files/${a.id}`} className="block overflow-hidden rounded-xl border border-line bg-surface-2 transition hover:shadow-md">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/files/${a.id}/download?inline=1`} alt={a.title} className="max-h-56 max-w-xs object-cover" loading="lazy" />
              </Link>
            ) : (
              <Link key={a.id} href={resourceHref(a.kind, a.id)} className="flex max-w-xs items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2 text-sm transition hover:border-primary/40 hover:shadow-sm">
                <KindIcon kind={a.kind} className="h-5 w-5 text-primary" />
                <span className="min-w-0"><span className="block truncate font-medium text-ink">{a.title}</span>{a.size != null && <span className="text-[11px] text-muted">{formatBytes(a.size)}</span>}</span>
              </Link>
            ))}
          </div>
        )}
        {m.convertedTo && (
          <Link href={resourceHref(m.convertedTo.kind, m.convertedTo.id)} className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-primary/40 bg-primary-soft/50 px-2 py-1 text-xs text-primary hover:bg-primary-soft">
            <KindIcon kind={m.convertedTo.kind} className="h-3.5 w-3.5" />Turned into {m.convertedTo.kind}: <b className="font-medium">{m.convertedTo.title}</b>
          </Link>
        )}
        {m.reactions.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {m.reactions.map((r) => (
              <Tip key={r.emoji} content={r.names.join(', ')}>
                <button onClick={() => act(() => toggleReaction(m.id, r.emoji))} aria-pressed={r.mine}
                  className={cn('flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs transition', r.mine ? 'border-primary/50 bg-primary-soft text-primary' : 'border-line bg-surface text-ink-2 hover:border-line-strong')}>
                  <span>{r.emoji}</span><span className="font-medium">{r.count}</span>
                </button>
              </Tip>
            ))}
          </div>
        )}
        {isRoot && !inThread && m.replyCount > 0 && (
          <Link href={threadHref} scroll={false} className="mt-1 inline-flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs font-medium text-primary hover:bg-primary-soft">
            <span className="flex -space-x-1.5">{(m.replyPeople ?? []).slice(0, 3).map((p) => <Avatar key={p.id} id={p.id} name={p.name} size={18} ring />)}</span>
            {m.replyCount} {m.replyCount === 1 ? 'reply' : 'replies'}<span className="font-normal text-muted">· last {m.lastReplyAt ? fmtDateTime(m.lastReplyAt, me.timezone, 'd MMM, HH:mm') : ''}</span>
          </Link>
        )}
      </div>

      {/* hover actions */}
      <div className="absolute -top-3 right-3 z-10 hidden items-center gap-0.5 rounded-xl border border-line bg-surface p-0.5 shadow-md group-focus-within:flex group-hover:flex">
        {ch.level >= 1 && QUICK.slice(0, 3).map((e) => <button key={e} onClick={() => act(() => toggleReaction(m.id, e))} className="rounded-lg px-1.5 py-1 text-sm hover:bg-surface-2" aria-label={`React ${e}`}>{e}</button>)}
        <Pop trigger={<button className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Add reaction"><SmilePlus className="h-4 w-4" /></button>}>
          <div className="grid grid-cols-4 gap-1 p-1">{QUICK.map((e) => <button key={e} onClick={() => act(() => toggleReaction(m.id, e))} className="rounded-lg p-1.5 text-lg hover:bg-surface-2">{e}</button>)}</div>
        </Pop>
        {isRoot && !inThread && <Tip content="Reply in thread"><Link href={threadHref} scroll={false} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Reply in thread"><MessageSquareReply className="h-4 w-4" /></Link></Tip>}
        <Menu trigger={<button className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="More actions"><Ellipsis className="h-4 w-4" /></button>}>
          {mine && <MenuItem icon={<Pencil />} onSelect={() => setEditing(true)}>Edit</MenuItem>}
          {(ch.level >= 3 || mine) && <MenuItem icon={<Pin />} onSelect={() => act(() => togglePin(m.id))}>{m.pinned ? 'Unpin' : 'Pin to channel'}</MenuItem>}
          {isRoot && mine && <MenuItem icon={<CircleQuestionMark />} onSelect={() => act(() => markAsQuestion(m.id, !m.isQuestion))}>{m.isQuestion ? 'Not a question' : 'Mark as question'}</MenuItem>}
          {isRoot && m.isQuestion && (mine || ch.level >= 3) && <MenuItem icon={<CircleCheck />} onSelect={() => act(() => setAnswered(m.id, !m.answeredAt))}>{m.answeredAt ? 'Mark unanswered' : 'Mark answered'}</MenuItem>}
          <MenuItem icon={<LinkIcon />} onSelect={() => { navigator.clipboard.writeText(`${location.origin}/messages/${ch.id}${m.threadRootId ? `?thread=${m.threadRootId}` : ''}#m-${m.id}`); toast('success', 'Link copied'); }}>Copy link</MenuItem>
          {isRoot && ch.level >= 2 && <>
            <MenuSeparator /><MenuLabel>Turn this conversation into…</MenuLabel>
            <MenuItem icon={<ListChecks />} onSelect={() => setTaskOpen(true)}>A task</MenuItem>
            <MenuItem icon={<Gavel />} onSelect={() => act(() => convertToDecision(m.id))}>A draft decision</MenuItem>
            <MenuItem icon={<CalendarPlus />} onSelect={() => setAgendaOpen(true)}>A meeting agenda item</MenuItem>
            <MenuItem icon={<FileText />} onSelect={() => act(() => convertToDocument(m.id))}>A knowledge page</MenuItem>
          </>}
          {(mine || ch.level >= 4) && <><MenuSeparator /><MenuItem danger icon={<Trash />} onSelect={() => { if (confirm('Delete this message? Replies stay visible.')) act(() => deleteMessage(m.id)); }}>Delete</MenuItem></>}
        </Menu>
      </div>
      {taskOpen && <NewTaskButton hideTrigger open={taskOpen} onOpenChange={setTaskOpen} groups={task.groups} defaultGroup={ch.groupId} statuses={task.statuses} priorities={task.priorities} projects={[]}
        origin={{ id: ch.id, messageId: m.id }} defaults={{ title: plainMentions(m.body).split('\n')[0].slice(0, 200), description: `From the discussion in ${ch.type === 'dm' ? 'a direct message' : '#' + ch.title}:\n\n${plainMentions(m.body)}` }} />}
      {agendaOpen && <AgendaDialog messageId={m.id} onClose={() => setAgendaOpen(false)} />}
    </div>
  );
}

function Highlighted({ text, q }: { text: string; q: string }) {
  const words = q.split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join('|')})`, 'gi'));
  return <>{parts.map((p, i) => i % 2 ? <mark key={i} className="rounded bg-ochre/30 px-0.5 text-ink">{p}</mark> : p)}</>;
}

function AgendaDialog({ messageId, onClose }: { messageId: string; onClose: () => void }) {
  const [meetings, setMeetings] = useState<{ id: string; title: string; startsAt: Date | null; code: string | null }[] | null>(null);
  const toast = useToast();
  const router = useRouter();
  const [, start] = useTransition();
  useEffect(() => { meetingsForAgenda().then(setMeetings); }, []);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Add to a meeting agenda" description="The message and its replies become an agenda item, linked back to this conversation.">
      {!meetings ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted" /> : meetings.length === 0 ? <Notice>There are no upcoming meetings you can edit. <Link href="/calendar?new=1" className="underline">Schedule one</Link>.</Notice> : (
        <ul className="space-y-1">
          {meetings.map((mt) => (
            <li key={mt.id}><button className="flex w-full items-center gap-3 rounded-xl border border-line px-3 py-2 text-left text-sm hover:border-primary/40 hover:bg-primary-soft/40"
              onClick={() => start(async () => { const r = await convertToAgendaItem(messageId, mt.id); if (r.ok) { toast('success', 'Added to the agenda'); onClose(); router.refresh(); } else toast('error', r.error); })}>
              <CalendarPlus className="h-4 w-4 text-primary" /><span className="flex-1 truncate font-medium">{mt.title}</span>{mt.code && <Badge>{mt.code}</Badge>}
              <span className="text-xs text-muted">{mt.startsAt ? new Date(mt.startsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'Date TBC'}</span>
            </button></li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function PollCard({ poll, canVote, tz }: { tz: string; poll: NonNullable<Msg['poll']>; canVote: boolean }) {
  const [sel, setSel] = useState<number[]>(poll.myVotes);
  const [, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  useEffect(() => setSel(poll.myVotes), [poll.myVotes]);
  const closed = !!poll.closesAt && new Date(poll.closesAt) < new Date();
  const total = poll.votes.reduce((a, b) => a + b, 0) || 1;
  const voted = poll.myVotes.length > 0;
  const max = Math.max(...poll.votes);
  const submit = (next: number[]) => start(async () => { const r = await votePoll(poll.id, next); if (!r.ok) toast('error', r.error); router.refresh(); });
  return (
    <div className="mt-1.5 max-w-md rounded-2xl border border-line bg-surface p-4 shadow-sm">
      <div className="flex items-start gap-2"><ChartColumn className="mt-0.5 h-4 w-4 text-accent" /><p className="flex-1 font-medium text-ink">{poll.question}</p></div>
      <ul className="mt-3 space-y-1.5">
        {poll.options.map((o, i) => {
          const pct = Math.round((poll.votes[i] / total) * 100);
          const chosen = sel.includes(i);
          return (
            <li key={i}>
              <button disabled={!canVote || closed} onClick={() => { const next = poll.multiple ? (chosen ? sel.filter((x) => x !== i) : [...sel, i]) : [i]; setSel(next); submit(next); }}
                className={cn('relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-sm transition', chosen ? 'border-primary bg-primary-soft/40' : 'border-line hover:border-line-strong', (closed || !canVote) && 'cursor-default')}>
                {(voted || closed) && <span className={cn('absolute inset-y-0 left-0 origin-left animate-[grow-x_0.6s_ease-out]', poll.votes[i] === max && max > 0 ? 'bg-accent/15' : 'bg-surface-3/70')} style={{ width: `${pct}%` }} />}
                <span className="relative flex items-center gap-2">
                  <span className={cn('grid h-4 w-4 shrink-0 place-items-center border', poll.multiple ? 'rounded' : 'rounded-full', chosen ? 'border-primary bg-primary text-primary-fg' : 'border-line-strong')}>{chosen && <CircleCheck className="h-3 w-3" />}</span>
                  <span className="flex-1">{o}</span>
                  {(voted || closed) && <span className="text-xs font-medium text-muted">{pct}% · {poll.votes[i]}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] text-muted">
        {poll.voters} {poll.voters === 1 ? 'person has' : 'people have'} voted{poll.multiple ? ' · several answers allowed' : ''}{poll.anonymous ? ' · anonymous' : ''}
        {poll.closesAt && ` · ${closed ? 'closed' : 'closes'} ${fmtDateTime(poll.closesAt, tz, 'd MMM, HH:mm')}`}
        {!voted && !closed && canVote && ' · results appear after you vote'}
      </p>
    </div>
  );
}

/* ----------------------------------------------------------------------------- Composer */

export function Composer({ channelId, threadRootId, initial, placeholder, onSending, onSent, allowPoll, allowQuestion }: {
  channelId: string; threadRootId: string | null; initial: string; placeholder: string; onSending?: (body: string) => void; onSent?: () => void; allowPoll?: boolean; allowQuestion?: boolean;
}) {
  const [body, setBody] = useState(initial);
  const [question, setQuestion] = useState(false);
  const [files, setFiles] = useState<{ key: string; name: string; id?: string; error?: string; size: number }[]>([]);
  const [poll, setPoll] = useState<{ q: string; options: string[]; multiple: boolean; anonymous: boolean; closes: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [savedDraft, setSavedDraft] = useState<'idle' | 'saving' | 'saved'>('idle');
  const fileInput = useRef<HTMLInputElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const toast = useToast();
  const dirty = useRef(false);

  useEffect(() => {
    if (!dirty.current) return;
    setSavedDraft('saving');
    const t = setTimeout(async () => { await saveDraft(channelId, threadRootId, body); setSavedDraft('saved'); }, 900);
    return () => clearTimeout(t);
  }, [body, channelId, threadRootId]);

  const upload = async (list: FileList | File[]) => {
    for (const f of Array.from(list)) {
      const key = crypto.randomUUID();
      setFiles((x) => [...x, { key, name: f.name, size: f.size }]);
      const fd = new FormData(); fd.set('channel_id', channelId); fd.set('file', f);
      try {
        const r = await fetch('/api/messages/attach', { method: 'POST', body: fd });
        const j = await r.json();
        setFiles((x) => x.map((y) => (y.key === key ? (r.ok ? { ...y, id: j.id } : { ...y, error: j.error ?? 'Upload failed' }) : y)));
      } catch { setFiles((x) => x.map((y) => (y.key === key ? { ...y, error: 'Upload failed' } : y))); }
    }
  };

  const send = async () => {
    const text = body.trim();
    const ready = files.filter((f) => f.id);
    if (sending || files.some((f) => !f.id && !f.error)) return;
    if (!text && !ready.length && !(poll && poll.q.trim())) return;
    const fd = new FormData();
    fd.set('body', text);
    if (threadRootId) fd.set('thread_root_id', threadRootId);
    if (question) fd.set('is_question', 'on');
    ready.forEach((f) => fd.append('attachment', f.id!));
    if (poll) {
      fd.set('poll_question', poll.q); poll.options.forEach((o) => fd.append('poll_option', o));
      if (poll.multiple) fd.set('poll_multiple', 'on'); if (poll.anonymous) fd.set('poll_anonymous', 'on'); if (poll.closes) fd.set('poll_closes', new Date(poll.closes).toISOString());
    }
    setSending(true);
    if (text) onSending?.(text);
    dirty.current = false;
    setBody(''); setFiles([]); setPoll(null); setQuestion(false); setSavedDraft('idle');
    const r = await sendMessage(channelId, fd);
    setSending(false);
    if (!r.ok) { toast('error', r.error); setBody(text); }
    onSent?.();
    ta.current?.focus();
  };

  return (
    <div className="border-t border-line bg-surface/70 px-3 pb-3 pt-2 backdrop-blur sm:px-4"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); upload(e.dataTransfer.files); } }}>
      {poll && (
        <div className="mb-2 rounded-2xl border border-accent/30 bg-accent/5 p-3 animate-rise">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium text-ink"><ChartColumn className="h-4 w-4 text-accent" />Poll<button className="ml-auto text-muted hover:text-ink" onClick={() => setPoll(null)} aria-label="Remove poll"><X className="h-4 w-4" /></button></div>
          <Input value={poll.q} onChange={(e) => setPoll({ ...poll, q: e.target.value })} placeholder="Ask a question" className="mb-2" aria-label="Poll question" />
          {poll.options.map((o, i) => (
            <div key={i} className="mb-1.5 flex gap-2">
              <Input value={o} onChange={(e) => setPoll({ ...poll, options: poll.options.map((x, j) => (j === i ? e.target.value : x)) })} placeholder={`Option ${i + 1}`} className="h-8" aria-label={`Option ${i + 1}`} />
              {poll.options.length > 2 && <button className="text-muted hover:text-danger" onClick={() => setPoll({ ...poll, options: poll.options.filter((_, j) => j !== i) })} aria-label="Remove option"><X className="h-4 w-4" /></button>}
            </div>
          ))}
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            {poll.options.length < 20 && <button className="font-medium text-primary" onClick={() => setPoll({ ...poll, options: [...poll.options, ''] })}>+ Add option</button>}
            <label className="flex items-center gap-1"><input type="checkbox" checked={poll.multiple} onChange={(e) => setPoll({ ...poll, multiple: e.target.checked })} />Allow several answers</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={poll.anonymous} onChange={(e) => setPoll({ ...poll, anonymous: e.target.checked })} />Anonymous</label>
            <label className="flex items-center gap-1">Closes <input type="datetime-local" value={poll.closes} onChange={(e) => setPoll({ ...poll, closes: e.target.value })} className="rounded border border-line bg-surface px-1 py-0.5" /></label>
          </div>
        </div>
      )}
      <div className={cn('rounded-2xl border bg-surface px-3 pt-2 shadow-sm transition focus-within:border-primary/60 focus-within:shadow-md', question ? 'border-ochre/60' : 'border-line')}>
        {files.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {files.map((f) => (
              <span key={f.key} className={cn('flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs', f.error ? 'border-danger/40 text-danger' : 'border-line bg-surface-2 text-ink-2')}>
                {!f.id && !f.error ? <Loader2 className="h-3 w-3 animate-spin" /> : <Paperclip className="h-3 w-3" />}
                <span className="max-w-40 truncate">{f.name}</span>{f.error && <span>— {f.error}</span>}
                <button onClick={() => setFiles((x) => x.filter((y) => y.key !== f.key))} aria-label={`Remove ${f.name}`}><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        )}
        <MentionTextarea ref={ta} value={body} onValueChange={(v) => { dirty.current = true; setBody(v); }} onSubmit={send} placeholder={placeholder} aria-label={placeholder}
          onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); upload(e.clipboardData.files); } }} />
        <div className="flex items-center gap-0.5 py-1.5">
          <Tip content="Attach files"><button type="button" onClick={() => fileInput.current?.click()} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Attach files"><Paperclip className="h-4 w-4" /></button></Tip>
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => { if (e.target.files) upload(e.target.files); e.target.value = ''; }} />
          {allowPoll && <Tip content="Create a poll"><button type="button" onClick={() => setPoll(poll ? null : { q: '', options: ['', ''], multiple: false, anonymous: false, closes: '' })} className={cn('rounded-lg p-1.5 hover:bg-surface-2', poll ? 'text-accent' : 'text-muted hover:text-ink')} aria-label="Create a poll"><ChartColumn className="h-4 w-4" /></button></Tip>}
          {allowQuestion && <Tip content="Mark as a question — it stays highlighted until someone answers"><button type="button" onClick={() => setQuestion((q) => !q)} aria-pressed={question} className={cn('flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs hover:bg-surface-2', question ? 'bg-ochre/15 font-medium text-ochre' : 'text-muted hover:text-ink')}><CircleQuestionMark className="h-4 w-4" />{question && 'Question'}</button></Tip>}
          <span className="ml-auto mr-2 hidden text-[11px] text-muted sm:block">{savedDraft === 'saving' ? 'Saving draft…' : savedDraft === 'saved' && body ? 'Draft saved' : <><b>Enter</b> to send · <b>Shift+Enter</b> new line · <b>@</b> to mention</>}</span>
          <button type="button" onClick={send} disabled={sending} aria-label="Send"
            className={cn('grid h-8 w-8 place-items-center rounded-xl transition', body.trim() || files.some((f) => f.id) || poll ? 'bg-primary text-primary-fg shadow-sm hover:bg-primary-hover' : 'bg-surface-2 text-muted')}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------- Thread pane */

export function ThreadPane({ ch, root, replies, me, draft, task }: { ch: ChannelInfo; root: Msg; replies: Msg[]; me: { id: string; name: string; timezone: string }; draft: string; task: TaskCtx }) {
  const router = useRouter();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [replies.length]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement)?.closest('textarea')) router.push(`/messages/${ch.id}`, { scroll: false }); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [ch.id, router]);
  return (
    <aside className="flex min-h-0 w-full flex-col border-l border-line bg-surface/60 animate-[slide-in-right_0.22s_ease-out] lg:w-[26rem]" aria-label="Thread">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <MessageSquareReply className="h-4 w-4 text-primary" />
        <h2 className="font-display font-semibold text-ink">Thread</h2>
        <span className="truncate text-xs text-muted">in {ch.type === 'dm' || ch.type === 'group_dm' ? 'direct message' : `#${ch.title}`}</span>
        <Link href={`/messages/${ch.id}`} scroll={false} className="ml-auto rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Close thread"><X className="h-4 w-4" /></Link>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-3 pt-1">
        <MessageItem m={root} me={me} ch={ch} compact={false} task={task} inThread />
        <div className="my-2 flex items-center gap-3 px-4 text-[11px] text-muted"><span>{replies.length} {replies.length === 1 ? 'reply' : 'replies'}</span><span className="h-px flex-1 bg-line" /></div>
        {replies.map((r, i) => <MessageItem key={r.id} m={r} me={me} ch={ch} task={task} inThread
          compact={i > 0 && replies[i - 1].authorId === r.authorId && new Date(r.createdAt).getTime() - new Date(replies[i - 1].createdAt).getTime() < 5 * 60_000} />)}
        <div ref={end} />
      </div>
      {ch.level >= 2 && !ch.archived && <Composer channelId={ch.id} threadRootId={root.id} initial={draft} placeholder="Reply in thread…" onSent={() => router.refresh()} />}
    </aside>
  );
}

