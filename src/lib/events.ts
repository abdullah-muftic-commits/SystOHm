import type { Tx } from './db';

/**
 * Audit, activity, notification and realtime helpers. They must be called inside `asUser`
 * transactions: the actor is always the verified session user set by the server, never client input.
 */
export type AuditOpts = {
  resourceId?: string | null; groupId?: string | null; old?: unknown; new?: unknown;
  versionId?: string | null; security?: boolean; ip?: string | null;
};

export async function audit(tx: Tx, event: string, o: AuditOpts = {}) {
  const j = (v: unknown) => (v === undefined || v === null ? null : tx.json(v as never));
  await tx`select app.audit(${event}, ${o.resourceId ?? null}, ${o.groupId ?? null}, ${j(o.old)}, ${j(o.new)},
                            ${o.versionId ?? null}, ${o.security ?? false}, ${o.ip ?? null})`;
}

export async function activity(tx: Tx, verb: string, resourceId: string | null, groupId: string | null, summary: string, data: Record<string, unknown> = {}) {
  await tx`select app.activity(${verb}, ${resourceId}, ${groupId}, ${summary}, ${tx.json(data as never)})`;
}

export type NotifyInput = {
  type: 'mention' | 'task_assigned' | 'task_due' | 'review_request' | 'announcement' | 'collab_request' | 'meeting' | 'comment'
      | 'decision' | 'message' | 'approval' | 'membership' | 'system' | 'dm';
  title: string; body?: string | null; resourceId?: string | null; link?: string | null; groupKey?: string | null;
};

/** Notifies users (the database drops notifications for recipients who cannot see the resource). */
export async function notify(tx: Tx, userIds: (string | null | undefined)[], n: NotifyInput) {
  const ids = [...new Set(userIds.filter(Boolean))] as string[];
  for (const id of ids) {
    await tx`select app.notify(${id}, ${n.type}, ${n.title}, ${n.body ?? null}, ${n.resourceId ?? null}, ${n.link ?? null},
                               ${n.groupKey ? `${n.groupKey}` : null})`;
    await tx`select pg_notify('sc_events', ${JSON.stringify({ t: 'notification', u: id })})`;
  }
}

/** Broadcast a lightweight realtime event (ids only — clients re-fetch through permission-checked APIs). */
export async function broadcast(tx: Tx, payload: Record<string, unknown>) {
  await tx`select pg_notify('sc_events', ${JSON.stringify(payload)})`;
}

/** Parse @[Name](user-id) mention tokens from message/comment bodies. */
export function extractMentions(body: string): string[] {
  const ids = new Set<string>();
  for (const m of body.matchAll(/@\[[^\]]{1,120}\]\(([0-9a-f-]{36})\)/g)) ids.add(m[1]);
  return [...ids];
}
