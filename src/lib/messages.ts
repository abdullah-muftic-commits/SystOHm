import 'server-only';
import type { Tx } from './db';

export type ChannelListRow = {
  id: string; title: string; channelType: string; topic: string | null; groupId: string | null; groupCode: string | null; groupColor: string | null;
  visibility: string; unread: number; mentions: number; lastAt: Date | null; muted: boolean; dmPeople: { id: string; name: string }[] | null; archived: boolean;
};

/**
 * Channels the user can see (row-level security decides), with unread counts.
 * Group channels for groups the user does not belong to are omitted from the sidebar
 * unless the user has joined them explicitly; they remain reachable through the group workspace.
 */
export async function listChannels(tx: Tx, userId: string, o: { groupId?: string; all?: boolean } = {}) {
  return tx<ChannelListRow[]>`
    with mine as (select group_id from group_memberships where user_id = ${userId})
    select r.id, r.title, c.channel_type, c.topic, r.owner_group_id as group_id, g.code as group_code, g.color as group_color, r.visibility::text,
           r.archived_at is not null as archived, coalesce(cm.muted, false) as muted,
           (select max(m.created_at) from messages m where m.channel_id = r.id and m.deleted_at is null) as last_at,
           (select count(*)::int from messages m where m.channel_id = r.id and m.thread_root_id is null and m.deleted_at is null and m.author_id <> ${userId}
               and m.created_at > coalesce(cm.last_read_at, now() - interval '3 days')) as unread,
           (select count(*)::int from mentions x join messages m on m.id = x.message_id where m.channel_id = r.id and x.mentioned_user_id = ${userId} and x.read_at is null) as mentions,
           case when c.channel_type in ('dm','group_dm') then (
             select json_agg(json_build_object('id', gr.user_id, 'name', app.display_name(gr.user_id)))
               from (select user_id from resource_grants where resource_id = r.id union select r.created_by) gr where gr.user_id <> ${userId}) end as dm_people
      from channels c join resources r on r.id = c.resource_id
      left join groups g on g.id = r.owner_group_id
      left join channel_members cm on cm.channel_id = r.id and cm.user_id = ${userId}
     where r.deleted_at is null
       and (${o.groupId ?? null}::uuid is null or r.owner_group_id = ${o.groupId ?? null})
       and (${!!o.all} or ${o.groupId ?? null}::uuid is not null or cm.user_id is not null or c.channel_type in ('dm','group_dm','hub')
            or r.owner_group_id in (select group_id from mine) or (c.channel_type = 'request' and r.created_by = ${userId}))
     order by c.channel_type = 'hub' desc, g.code nulls first, last_at desc nulls last`;
}

export type MessageRow = {
  id: string; channelId: string; threadRootId: string | null; authorId: string | null; authorName: string; body: string; isQuestion: boolean;
  answeredAt: Date | null; pinned: boolean; createdAt: Date; editedAt: Date | null; deletedAt: Date | null; replyCount: number; lastReplyAt: Date | null;
  replyPeople: { id: string; name: string }[] | null; reactions: { emoji: string; count: number; mine: boolean; names: string[] }[];
  attachments: { id: string; kind: string; title: string; mime: string | null; size: number | null }[];
  poll: { id: string; question: string; options: string[]; multiple: boolean; anonymous: boolean; closesAt: Date | null; votes: number[]; myVotes: number[]; voters: number } | null;
  convertedTo: { id: string; kind: string; title: string } | null;
};

export async function listMessages(tx: Tx, userId: string, channelId: string, o: { threadRootId?: string; before?: Date; limit?: number; ids?: string[]; pinned?: boolean } = {}) {
  const limit = o.limit ?? 60;
  const rows = await tx<MessageRow[]>`
    select m.id, m.channel_id, m.thread_root_id, m.author_id, app.display_name(m.author_id) as author_name,
           case when m.deleted_at is null then m.body else '' end as body, m.is_question, m.answered_at, m.pinned, m.created_at, m.edited_at, m.deleted_at,
           (select count(*)::int from messages t where t.thread_root_id = m.id and t.deleted_at is null) as reply_count,
           (select max(t.created_at) from messages t where t.thread_root_id = m.id and t.deleted_at is null) as last_reply_at,
           (select json_agg(json_build_object('id', p.author_id, 'name', app.display_name(p.author_id))) from (select distinct author_id from messages t where t.thread_root_id = m.id and t.deleted_at is null limit 5) p) as reply_people,
           coalesce((select json_agg(json_build_object('emoji', x.emoji, 'count', x.n, 'mine', x.mine, 'names', x.names) order by x.first)
                       from (select emoji, count(*)::int as n, bool_or(user_id = ${userId}) as mine, min(created_at) as first,
                                    array_agg(app.display_name(user_id) order by created_at) as names
                               from message_reactions where message_id = m.id group by emoji) x), '[]') as reactions,
           coalesce((select json_agg(json_build_object('id', r.id, 'kind', r.kind, 'title', r.title, 'mime', fv.mime_type, 'size', fv.size_bytes))
                       from resources r left join files f on f.resource_id = r.id left join file_versions fv on fv.id = f.current_version_id
                      where r.id = any(m.attachments) and r.deleted_at is null), '[]') as attachments,
           (select json_build_object('id', p.id, 'question', p.question, 'options', p.options, 'multiple', p.multiple, 'anonymous', p.anonymous, 'closesAt', p.closes_at,
                     'votes', (select coalesce(json_agg(coalesce((select count(*) from poll_votes v where v.poll_id = p.id and v.option_idx = i - 1), 0) order by i), '[]') from generate_subscripts(p.options, 1) i),
                     'myVotes', coalesce((select json_agg(option_idx) from poll_votes v where v.poll_id = p.id and v.user_id = ${userId}), '[]'),
                     'voters', (select count(distinct user_id) from poll_votes v where v.poll_id = p.id))
              from polls p where p.message_id = m.id) as poll,
           (select json_build_object('id', r.id, 'kind', r.kind, 'title', r.title) from resources r where r.id = m.converted_to) as converted_to
      from messages m
     where m.channel_id = ${channelId}
       and ${o.ids ? tx`m.id = any(${o.ids})` : o.pinned ? tx`m.pinned and m.deleted_at is null` : o.threadRootId ? tx`(m.id = ${o.threadRootId} or m.thread_root_id = ${o.threadRootId})` : tx`m.thread_root_id is null`}
       and (${o.before ?? null}::timestamptz is null or m.created_at < ${o.before ?? null})
     order by m.created_at desc
     limit ${limit}`;
  return rows.reverse();
}

export async function markChannelRead(tx: Tx, userId: string, channelId: string) {
  await tx`insert into channel_members(channel_id, user_id, last_read_at) values (${channelId}, ${userId}, now())
           on conflict (channel_id, user_id) do update set last_read_at = now()`;
  await tx`update mentions set read_at = now() where mentioned_user_id = ${userId} and read_at is null
             and message_id in (select id from messages where channel_id = ${channelId})`;
}

export function dmKey(ids: string[]) { return [...new Set(ids)].sort().join(':'); }
