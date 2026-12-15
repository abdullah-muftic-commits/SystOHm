'use server';

import { redirect } from 'next/navigation';
import { requireUser, requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run, str, optStr, list, UserError } from '@/lib/action';
import { createResource, requireLevel, type Visibility } from '@/lib/resources';
import { audit, activity, notify, broadcast, extractMentions } from '@/lib/events';
import { dmKey, markChannelRead } from '@/lib/messages';
import { markdownToJson } from '@/lib/editor/convert';
import { jsonToText, wordCount } from '@/lib/editor/extensions';
import type { Tx } from '@/lib/db';

const UUID = /^[0-9a-f-]{36}$/i;

async function channelOf(tx: Tx, messageId: string) {
  const [m] = await tx<{ channelId: string; authorId: string; body: string; threadRootId: string | null; deletedAt: Date | null }[]>`
    select channel_id, author_id, body, thread_root_id, deleted_at from messages where id = ${messageId}`;
  if (!m) throw new UserError('Message not found.');
  return m;
}

/* ------------------------------------------------------------------ channels */

export async function createChannel(fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const title = str(fd, 'title').toLowerCase().replace(/[^a-z0-9\-_ ]/g, '').trim().replace(/\s+/g, '-');
    if (!title) throw new UserError('Give the channel a short name, for example “methods”.');
    const groupId = optStr(fd, 'group_id');
    const visibility = (optStr(fd, 'visibility') ?? (groupId ? 'group' : 'action')) as Visibility;
    const shared = list(fd, 'shared_groups').filter((g) => UUID.test(g));
    const id = await asUser(u.id, async (tx) => {
      const [ok] = await tx<{ v: boolean }[]>`select app.can_create(${groupId}::uuid, ${visibility}::visibility, 'channel'::resource_kind, null::uuid) as v`;
      if (!ok?.v) throw new UserError('You cannot create a channel here. Group channels are created by members of that group.');
      const id = await createResource(tx, u.id, {
        kind: 'channel', title, description: optStr(fd, 'topic'), ownerGroupId: groupId, visibility, memberLevel: 'edit', actionLevel: 'comment',
        sharedGroups: shared.map((g) => ({ groupId: g, level: 'comment' as const })),
      });
      await tx`insert into channels(resource_id, channel_type, topic) values (${id}, ${groupId ? 'topic' : 'hub'}, ${optStr(fd, 'topic')})`;
      await tx`insert into channel_members(channel_id, user_id) values (${id}, ${u.id})`;
      await audit(tx, 'channel.created', { resourceId: id, groupId, new: { title, visibility } });
      await activity(tx, 'created', id, groupId, `created the channel #${title}`);
      return id;
    });
    redirect(`/messages/${id}`);
  });
}

/** Opens (or creates) the direct conversation between the current user and the given people. */
export async function openDirect(fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const people = list(fd, 'people').filter((p) => UUID.test(p) && p !== u.id).slice(0, 12);
    if (!people.length) throw new UserError('Choose at least one person.');
    const key = dmKey([u.id, ...people]);
    const id = await asUser(u.id, async (tx) => {
      const [existing] = await tx<{ id: string }[]>`select resource_id as id from channels where dm_key = ${key}`;
      if (existing) return existing.id;
      const visible = await tx<{ id: string; name: string }[]>`select id, app.display_name(id) as name from users where id = any(${people}) and status = 'active' and app.can_see_user(id)`;
      if (visible.length !== people.length) throw new UserError('Some of those people cannot receive messages.');
      const names = [u.name, ...visible.map((v) => v.name)].sort().join(', ');
      const id = await createResource(tx, u.id, { kind: 'channel', title: names.slice(0, 480), visibility: 'private', grants: visible.map((v) => ({ userId: v.id, level: 'edit' as const })) });
      await tx`insert into channels(resource_id, channel_type, dm_key) values (${id}, ${people.length > 1 ? 'group_dm' : 'dm'}, ${key})`;
      await tx`insert into channel_members(channel_id, user_id) values (${id}, ${u.id})`;
      await audit(tx, 'channel.dm_created', { resourceId: id, new: { participants: people.length + 1 } });
      return id;
    });
    redirect(`/messages/${id}`);
  });
}

export async function setChannelTopic(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'channel');
      const topic = optStr(fd, 'topic')?.slice(0, 300) ?? null;
      await tx`update channels set topic = ${topic} where resource_id = ${id}`;
      await audit(tx, 'channel.topic_changed', { resourceId: id, groupId: r.ownerGroupId, new: { topic } });
      await broadcast(tx, { t: 'msg', c: id });
    });
  }, 'Topic updated');
}

export async function setMuted(id: string, muted: boolean) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 1, 'channel');
      await tx`insert into channel_members(channel_id, user_id, muted) values (${id}, ${u.id}, ${muted}) on conflict (channel_id, user_id) do update set muted = ${muted}`;
    });
  }, muted ? 'Channel muted' : 'Channel unmuted');
}

export async function markRead(id: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, (tx) => markChannelRead(tx, u.id, id));
  });
}

/* ------------------------------------------------------------------ messages */

export async function sendMessage(channelId: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const body = str(fd, 'body').replace(/\s+$/, '');
    const pollQ = optStr(fd, 'poll_question');
    const pollOptions = list(fd, 'poll_option').map((o) => o.trim()).filter(Boolean).slice(0, 20);
    const attachments = list(fd, 'attachment').filter((a) => UUID.test(a)).slice(0, 20);
    if (!body && !pollQ && !attachments.length) throw new UserError('Write a message first.');
    if (body.length > 20000) throw new UserError('That message is too long (20 000 characters maximum). Consider a document instead.');
    if (pollQ && pollOptions.length < 2) throw new UserError('A poll needs at least two options.');
    const threadRoot = optStr(fd, 'thread_root_id');
    return asUser(u.id, async (tx) => {
      const ch = await requireLevel(tx, channelId, 2, 'channel');
      if (ch.archivedAt) throw new UserError('This channel is archived and read-only.');
      if (threadRoot) {
        const root = await channelOf(tx, threadRoot);
        if (root.channelId !== channelId || root.threadRootId) throw new UserError('That thread does not belong to this channel.');
      }
      // Attachments must be resources the sender can see; the server never reveals hidden items to others either.
      const okAtt = attachments.length ? (await tx<{ id: string }[]>`select id from resources where id = any(${attachments})`).map((r) => r.id) : [];
      const id = crypto.randomUUID();
      await tx`insert into messages(id, channel_id, thread_root_id, author_id, body, is_question, attachments)
               values (${id}, ${channelId}, ${threadRoot}, ${u.id}, ${body || (pollQ ? `📊 ${pollQ}` : '')}, ${fd.get('is_question') === 'on' && !threadRoot}, ${okAtt})`;
      if (pollQ) {
        const closes = optStr(fd, 'poll_closes');
        await tx`insert into polls(message_id, question, options, multiple, anonymous, closes_at)
                 values (${id}, ${pollQ.slice(0, 300)}, ${pollOptions.map((o) => o.slice(0, 200))}, ${fd.get('poll_multiple') === 'on'}, ${fd.get('poll_anonymous') === 'on'}, ${closes ? new Date(closes) : null})`;
      }
      await tx`delete from message_drafts where user_id = ${u.id} and channel_id = ${channelId} and coalesce(thread_root_id, '00000000-0000-0000-0000-000000000000') = coalesce(${threadRoot}::uuid, '00000000-0000-0000-0000-000000000000')`;
      await markChannelRead(tx, u.id, channelId);
      await tx`update resources set updated_at = now() where id = ${channelId} and app.can_edit(id)`;
      const [c] = await tx<{ channelType: string }[]>`select channel_type from channels where resource_id = ${channelId}`;
      const label = c.channelType === 'dm' || c.channelType === 'group_dm' ? 'a direct message' : `#${ch.title}`;
      const link = `/messages/${channelId}${threadRoot ? `?thread=${threadRoot}` : ''}#m-${id}`;
      const mentioned = extractMentions(body).filter((m) => m !== u.id);
      for (const m of mentioned) await tx`insert into mentions(mentioned_user_id, mentioned_by, resource_id, message_id, excerpt) values (${m}, ${u.id}, ${channelId}, ${id}, ${body.slice(0, 200)})`;
      await notify(tx, mentioned, { type: 'mention', title: `${u.name} mentioned you in ${label}`, body: body.slice(0, 200), resourceId: channelId, link });
      if (c.channelType === 'dm' || c.channelType === 'group_dm') {
        const others = await tx<{ userId: string }[]>`
          select g.user_id from resource_grants g left join channel_members cm on cm.channel_id = g.resource_id and cm.user_id = g.user_id
           where g.resource_id = ${channelId} and g.user_id <> ${u.id} and not coalesce(cm.muted, false)
          union select r.created_by from resources r where r.id = ${channelId} and r.created_by <> ${u.id}`;
        await notify(tx, others.map((o) => o.userId).filter((x) => !mentioned.includes(x)), { type: 'dm', title: `New message from ${u.name}`, body: body.slice(0, 200), resourceId: channelId, link, groupKey: `dm:${channelId}` });
      } else if (threadRoot) {
        const people = await tx<{ userId: string }[]>`select distinct author_id as user_id from messages where (id = ${threadRoot} or thread_root_id = ${threadRoot}) and author_id <> ${u.id}`;
        await notify(tx, people.map((p) => p.userId).filter((x) => !mentioned.includes(x)), { type: 'message', title: `${u.name} replied in a thread in ${label}`, body: body.slice(0, 200), resourceId: channelId, link, groupKey: `thread:${threadRoot}` });
      }
      if (threadRoot) {
        // A reply from someone other than the asker counts as an answer (the asker can still un-mark it).
        await tx`update messages set answered_at = coalesce(answered_at, now()) where id = ${threadRoot} and is_question and author_id <> ${u.id}`;
      }
      await broadcast(tx, { t: 'msg', c: channelId, m: id, th: threadRoot });
      return { id };
    });
  });
}

export async function editMessage(id: string, body: string) {
  return run(async () => {
    const u = await requireUser();
    const text = body.trim();
    if (!text) throw new UserError('A message cannot be empty. Delete it instead.');
    await asUser(u.id, async (tx) => {
      const m = await channelOf(tx, id);
      if (m.authorId !== u.id) throw new UserError('You can only edit your own messages.');
      await tx`update messages set body = ${text.slice(0, 20000)}, edited_at = now() where id = ${id}`;
      await broadcast(tx, { t: 'msg', c: m.channelId, m: id });
    });
  });
}

export async function deleteMessage(id: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const m = await channelOf(tx, id);
      const ch = await requireLevel(tx, m.channelId, 1, 'channel');
      if (m.authorId !== u.id && ch.level < 4) throw new UserError('Only the author or a channel manager can delete a message.');
      await tx`update messages set deleted_at = now(), pinned = false where id = ${id}`;
      await audit(tx, 'message.deleted', { resourceId: m.channelId, groupId: ch.ownerGroupId, old: { messageId: id, byAuthor: m.authorId === u.id } });
      await broadcast(tx, { t: 'msg', c: m.channelId, m: id });
    });
  }, 'Message deleted');
}

export async function toggleReaction(id: string, emoji: string) {
  return run(async () => {
    const u = await requireUser();
    if (!emoji || [...emoji].length > 4) throw new UserError('Invalid reaction.');
    await asUser(u.id, async (tx) => {
      const m = await channelOf(tx, id);
      const del = await tx`delete from message_reactions where message_id = ${id} and user_id = ${u.id} and emoji = ${emoji} returning 1`;
      if (!del.length) await tx`insert into message_reactions(message_id, user_id, emoji) values (${id}, ${u.id}, ${emoji})`;
      await broadcast(tx, { t: 'msg', c: m.channelId, m: id });
    });
  });
}

export async function togglePin(id: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const m = await channelOf(tx, id);
      const ch = await requireLevel(tx, m.channelId, 2, 'channel');
      if (ch.level < 3 && m.authorId !== u.id) throw new UserError('Only channel editors can pin other people’s messages.');
      const [r] = await tx<{ pinned: boolean }[]>`update messages set pinned = not pinned where id = ${id} returning pinned`;
      await audit(tx, r.pinned ? 'message.pinned' : 'message.unpinned', { resourceId: m.channelId, new: { messageId: id } });
      await broadcast(tx, { t: 'msg', c: m.channelId, m: id });
    });
  });
}

export async function setAnswered(id: string, answered: boolean) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const m = await channelOf(tx, id);
      const ch = await requireLevel(tx, m.channelId, 2, 'channel');
      if (m.authorId !== u.id && ch.level < 3) throw new UserError('Only the person who asked can change this.');
      await tx`update messages set is_question = true, answered_at = ${answered ? new Date() : null} where id = ${id}`;
      await broadcast(tx, { t: 'msg', c: m.channelId, m: id });
    });
  });
}

export async function markAsQuestion(id: string, q: boolean) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const m = await channelOf(tx, id);
      if (m.authorId !== u.id) throw new UserError('Only the author can mark a message as a question.');
      await tx`update messages set is_question = ${q}, answered_at = null where id = ${id}`;
      await broadcast(tx, { t: 'msg', c: m.channelId, m: id });
    });
  });
}

export async function votePoll(pollId: string, options: number[]) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const [p] = await tx<{ options: string[]; multiple: boolean; closesAt: Date | null; channelId: string }[]>`
        select p.options, p.multiple, p.closes_at, m.channel_id from polls p join messages m on m.id = p.message_id where p.id = ${pollId}`;
      if (!p) throw new UserError('Poll not found.');
      if (p.closesAt && p.closesAt < new Date()) throw new UserError('This poll has closed.');
      const valid = [...new Set(options)].filter((i) => Number.isInteger(i) && i >= 0 && i < p.options.length);
      if (!p.multiple && valid.length > 1) throw new UserError('Choose one option.');
      await tx`delete from poll_votes where poll_id = ${pollId} and user_id = ${u.id}`;
      for (const i of valid) await tx`insert into poll_votes(poll_id, user_id, option_idx) values (${pollId}, ${u.id}, ${i})`;
      await broadcast(tx, { t: 'msg', c: p.channelId });
    });
  });
}

export async function saveDraft(channelId: string, threadRootId: string | null, body: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const k = tx`coalesce(thread_root_id, '00000000-0000-0000-0000-000000000000') = coalesce(${threadRootId}::uuid, '00000000-0000-0000-0000-000000000000')`;
      if (!body.trim()) { await tx`delete from message_drafts where user_id = ${u.id} and channel_id = ${channelId} and ${k}`; return; }
      const up = await tx`update message_drafts set body = ${body.slice(0, 20000)}, updated_at = now() where user_id = ${u.id} and channel_id = ${channelId} and ${k} returning 1`;
      if (!up.length) await tx`insert into message_drafts(user_id, channel_id, thread_root_id, body) values (${u.id}, ${channelId}, ${threadRootId}, ${body.slice(0, 20000)})`;
    });
  });
}

/* ------------------------------------------------------------------ conversions */

async function threadText(tx: Tx, rootId: string) {
  const rows = await tx<{ name: string; body: string; createdAt: Date }[]>`
    select app.display_name(author_id) as name, body, created_at from messages where (id = ${rootId} or thread_root_id = ${rootId}) and deleted_at is null order by created_at`;
  const clean = (s: string) => s.replace(/@\[([^\]]+)\]\([0-9a-f-]{36}\)/g, '@$1');
  return { rows, first: clean(rows[0]?.body ?? ''), all: rows.map((r) => `**${r.name}**: ${clean(r.body)}`).join('\n\n') };
}

function titleFrom(s: string) {
  const line = s.split('\n').find((l) => l.trim())?.trim() ?? 'Untitled';
  return line.length > 120 ? line.slice(0, 117) + '…' : line;
}

/** Turns a message (with its thread) into a draft decision in the register, linked back to the conversation. */
export async function convertToDecision(messageId: string) {
  return run(async () => {
    const u = await requireMember();
    const id = await asUser(u.id, async (tx) => {
      const m = await channelOf(tx, messageId);
      const ch = await requireLevel(tx, m.channelId, 2, 'channel');
      const t = await threadText(tx, messageId);
      const groupId = ch.ownerGroupId;
      const vis: Visibility = groupId ? 'group' : 'private';
      const id = await createResource(tx, u.id, { kind: 'decision', title: titleFrom(t.first), ownerGroupId: groupId, visibility: vis, searchText: t.all, actionLevel: 'comment' });
      await tx`insert into decisions(resource_id, decision_type, decision_body, rationale, decision_status, proposed_by_user, proposed_by_group)
               values (${id}, ${groupId ? 'group' : 'informal'}, ${t.first}, ${'Discussion:\n\n' + t.all}, 'draft', ${u.id}, ${groupId})`;
      await tx`insert into resource_links(from_id, to_id, relation, created_by) values (${id}, ${m.channelId}, 'discussed in', ${u.id}) on conflict do nothing`;
      await tx`update messages set converted_to = ${id} where id = ${messageId}`;
      await audit(tx, 'decision.created', { resourceId: id, groupId, new: { from: 'message', messageId } });
      await activity(tx, 'created', id, groupId, `drafted the decision “${titleFrom(t.first)}” from a discussion`);
      await broadcast(tx, { t: 'msg', c: m.channelId, m: messageId });
      return id;
    });
    redirect(`/decisions/${id}`);
  });
}

/** Creates a collaborative document (knowledge page) seeded with the thread content. */
export async function convertToDocument(messageId: string) {
  return run(async () => {
    const u = await requireMember();
    const id = await asUser(u.id, async (tx) => {
      const m = await channelOf(tx, messageId);
      const ch = await requireLevel(tx, m.channelId, 2, 'channel');
      const t = await threadText(tx, messageId);
      const title = titleFrom(t.first);
      const json = markdownToJson(`# ${title}\n\n_Summarised from a discussion in #${ch.title}._\n\n${t.all}`);
      const groupId = ch.ownerGroupId;
      const id = await createResource(tx, u.id, { kind: 'document', title, ownerGroupId: groupId, visibility: groupId ? 'group' : 'private', category: 'Knowledge', searchText: jsonToText(json) });
      await tx`insert into documents(resource_id, content_json, word_count, last_edited_by, last_edited_at) values (${id}, ${tx.json(json as never)}, ${wordCount(jsonToText(json))}, ${u.id}, now())`;
      await tx`insert into document_versions(resource_id, version_number, name, kind, content_json, created_by) values (${id}, 1, 'Created from discussion', 'initial', ${tx.json(json as never)}, ${u.id})`;
      await tx`insert into document_contributors(resource_id, user_id) values (${id}, ${u.id}) on conflict do nothing`;
      await tx`insert into resource_links(from_id, to_id, relation, created_by) values (${id}, ${m.channelId}, 'created from', ${u.id}) on conflict do nothing`;
      await tx`update messages set converted_to = ${id} where id = ${messageId}`;
      await audit(tx, 'document.created', { resourceId: id, groupId, new: { from: 'message', messageId } });
      await activity(tx, 'created', id, groupId, `turned a discussion into the page “${title}”`);
      await broadcast(tx, { t: 'msg', c: m.channelId, m: messageId });
      return id;
    });
    redirect(`/docs/${id}`);
  });
}

/** Adds the message as an agenda item to a meeting the user can edit. */
export async function convertToAgendaItem(messageId: string, meetingId: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const m = await channelOf(tx, messageId);
      await requireLevel(tx, m.channelId, 1, 'channel');
      const mt = await requireLevel(tx, meetingId, 3, 'meeting');
      const t = await threadText(tx, messageId);
      const [{ n }] = await tx<{ n: number }[]>`select coalesce(max(position), -1)::int + 1 as n from meeting_agenda_items where meeting_id = ${meetingId}`;
      await tx`insert into meeting_agenda_items(meeting_id, position, title, notes, owner_id, source_resource_id)
               values (${meetingId}, ${n}, ${titleFrom(t.first)}, ${t.all.slice(0, 5000)}, ${m.authorId}, ${m.channelId})`;
      await tx`update messages set converted_to = coalesce(converted_to, ${meetingId}) where id = ${messageId}`;
      await audit(tx, 'meeting.agenda_item_added', { resourceId: meetingId, groupId: mt.ownerGroupId, new: { from: 'message', messageId } });
      await broadcast(tx, { t: 'msg', c: m.channelId, m: messageId });
    });
  }, 'Added to the agenda');
}

export async function meetingsForAgenda() {
  const u = await requireUser();
  return asUser(u.id, (tx) => tx<{ id: string; title: string; startsAt: Date | null; code: string | null }[]>`
    select r.id, r.title, m.starts_at, g.code from meetings m join resources r on r.id = m.resource_id left join groups g on g.id = r.owner_group_id
     where r.deleted_at is null and m.meeting_status in ('planning','scheduled') and (m.starts_at is null or m.starts_at > now() - interval '1 day') and app.can_edit(r.id)
     order by m.starts_at nulls last limit 20`);
}
