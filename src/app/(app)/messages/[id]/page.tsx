import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource, touchView } from '@/lib/resources';
import { listMessages, type MessageRow } from '@/lib/messages';
import { getSettings } from '@/lib/settings';
import { ChatView, ChannelHeader, ThreadPane, type Msg, type ChannelInfo } from '@/components/chat/chat';

const ser = (m: MessageRow): Msg => JSON.parse(JSON.stringify(m));

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const r = await asUser(u.id, (tx) => getResource(tx, id, 'channel'));
  return { title: r ? (r.visibility === 'private' ? 'Direct message' : `#${r.title}`) : 'Messages' };
}

export default async function ChannelPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ thread?: string; filter?: string; q?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser();
  const settings = await getSettings();
  const data = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'channel');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [c] = await tx<{ channelType: string; topic: string | null }[]>`select channel_type, topic from channels where resource_id = ${id}`;
    const [cm] = await tx<{ lastReadAt: Date; muted: boolean }[]>`select last_read_at, muted from channel_members where channel_id = ${id} and user_id = ${u.id}`;
    const people = c.channelType === 'dm' || c.channelType === 'group_dm'
      ? await tx<{ id: string; name: string }[]>`select x.id, app.display_name(x.id) as name from (select user_id as id from resource_grants where resource_id = ${id} union select created_by from resources where id = ${id}) x where x.id <> ${u.id}`
      : [];
    const [req] = await tx<{ id: string }[]>`select resource_id as id from collab_requests where channel_id = ${id}`;
    const filter = sp.filter === 'pinned' || sp.filter === 'questions' ? sp.filter : null;
    const q = sp.q?.trim().slice(0, 200) || null;
    let messages: MessageRow[];
    if (q) {
      const ids = await tx<{ id: string }[]>`select id from messages where channel_id = ${id} and deleted_at is null
         and (search_vector @@ websearch_to_tsquery('english', ${q}) or body ilike ${'%' + q.replace(/[%_\\]/g, '\\$&') + '%'}) order by created_at desc limit 100`;
      messages = await listMessages(tx, u.id, id, { ids: ids.map((x) => x.id), limit: 100 });
    } else if (filter === 'pinned') messages = await listMessages(tx, u.id, id, { pinned: true, limit: 100 });
    else if (filter === 'questions') {
      const ids = await tx<{ id: string }[]>`select id from messages where channel_id = ${id} and is_question and answered_at is null and deleted_at is null and thread_root_id is null`;
      messages = await listMessages(tx, u.id, id, { ids: ids.map((x) => x.id), limit: 100 });
    } else messages = await listMessages(tx, u.id, id, { limit: 80 });
    const [{ pinned, open }] = await tx<{ pinned: number; open: number }[]>`
      select count(*) filter (where pinned and deleted_at is null)::int as pinned,
             count(*) filter (where is_question and answered_at is null and deleted_at is null and thread_root_id is null)::int as open
        from messages where channel_id = ${id}`;
    let thread: { root: MessageRow; replies: MessageRow[] } | null = null;
    let threadDraft = '';
    if (sp.thread && /^[0-9a-f-]{36}$/i.test(sp.thread)) {
      const t = await listMessages(tx, u.id, id, { threadRootId: sp.thread, limit: 500 });
      const root = t.find((m) => m.id === sp.thread);
      if (root) thread = { root, replies: t.filter((m) => m.id !== sp.thread) };
      threadDraft = (await tx<{ body: string }[]>`select body from message_drafts where user_id = ${u.id} and channel_id = ${id} and thread_root_id = ${sp.thread}`)[0]?.body ?? '';
    }
    const draft = (await tx<{ body: string }[]>`select body from message_drafts where user_id = ${u.id} and channel_id = ${id} and thread_root_id is null`)[0]?.body ?? '';
    const ch: ChannelInfo = {
      id, title: r.title, type: c.channelType, topic: c.topic ?? r.description, groupId: r.ownerGroupId, groupCode: r.groupCode, groupColor: r.groupColor, visibility: r.visibility,
      level: r.level, archived: !!r.archivedAt, muted: cm?.muted ?? false, people, lastReadAt: cm?.lastReadAt?.toISOString() ?? null, requestId: req?.id ?? null,
    };
    return { ch, messages, pinned, open, thread, draft, threadDraft, filter, q };
  });
  if (!data) notFound();
  const { ch } = data;
  const task = {
    groups: u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name })),
    statuses: settings.task_statuses.items, priorities: settings.task_priorities.items,
  };
  const me = { id: u.id, name: u.name, timezone: u.timezone };
  return (
    <div className="flex min-w-0 flex-1">
      <div className={`min-w-0 flex-1 flex-col ${data.thread ? 'hidden lg:flex' : 'flex'}`}>
        <ChannelHeader ch={ch} pinnedCount={data.pinned} openQuestions={data.open} filter={data.filter} />
        {data.q && <div className="border-b border-line bg-ochre/10 px-5 py-2 text-xs text-ink-2">{data.messages.length} message{data.messages.length === 1 ? '' : 's'} matching “{data.q}” · <a href={`/messages/${id}`} className="font-medium text-primary underline">Clear search</a></div>}
        <ChatView key={`${id}:${data.filter}:${data.q}`} ch={ch} messages={data.messages.map(ser)} me={me} draft={data.draft} task={task} filter={data.filter ?? (data.q ? 'search' : null)} highlightQuery={data.q} />
      </div>
      {data.thread && <ThreadPane key={data.thread.root.id} ch={ch} root={ser(data.thread.root)} replies={data.thread.replies.map(ser)} me={me} draft={data.threadDraft} task={task} />}
    </div>
  );
}
