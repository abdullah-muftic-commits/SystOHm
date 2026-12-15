/**
 * SystOHm Connect — real-time collaboration server (Hocuspocus / Yjs).
 *
 *  - Documents are named `doc:<uuid>` (rich text) or `map:<uuid>` (systems maps).
 *  - Clients authenticate with a short-lived token signed by the web app (HMAC, SESSION_SECRET).
 *    The token proves identity only; the effective permission is re-read from PostgreSQL under
 *    row-level security every time a connection is made. Viewers and commenters get read-only connections.
 *  - Edits are persisted as the editing user (asUser), so a lock or permission change made in the
 *    meantime is enforced by the database itself.
 *  - Permission, lock and session-revocation events (pg NOTIFY) close affected connections so that
 *    clients reconnect and are re-authorised.
 */
import { Server } from '@hocuspocus/server';
import { TiptapTransformer } from '@hocuspocus/transformer';
import * as Y from 'yjs';
import postgres from 'postgres';
import { asUser, sys } from '../src/lib/db';
import { verifyToken } from '../src/lib/crypto';
import { schemaExtensions, jsonToText, wordCount } from '../src/lib/editor/extensions';

type Ctx = { userId: string; sessionId: string; name: string; level: number; kind: 'doc' | 'map'; resourceId: string };
const AUTO_VERSION_MINUTES = Number(process.env.AUTO_VERSION_MINUTES || 10);
const FIELD = 'default';
const exts = schemaExtensions({ collab: true });

/** Errors carrying `reason` are sent to the client (shown to the user, or 'stale' → reload). */
const deny = (reason: string) => Object.assign(new Error(reason), { reason });

const editorsSinceStore = new Map<string, Map<string, number>>(); // docName → userId → edits

/** Names look like `doc:<uuid>:<epoch>`; the epoch changes when a version is restored. */
function parseName(name: string): { kind: 'doc' | 'map'; id: string; epoch: number } | null {
  const m = name.match(/^(doc|map):([0-9a-f-]{36}):(\d+)$/i);
  return m ? { kind: m[1] as 'doc' | 'map', id: m[2], epoch: Number(m[3]) } : null;
}

async function currentEpoch(kind: 'doc' | 'map', id: string) {
  const [r] = kind === 'doc' ? await sys<{ e: number }[]>`select collab_epoch as e from documents where resource_id = ${id}`
                             : await sys<{ e: number }[]>`select collab_epoch as e from maps where resource_id = ${id}`;
  return r?.e ?? -1;
}

async function sessionValid(sessionId: string, userId: string) {
  const [s] = await sys<{ ok: boolean }[]>`
    select (s.revoked_at is null and s.expires_at > now() and u.status = 'active' and (not u.is_guest or u.guest_expires_at is null or u.guest_expires_at > now())) as ok
      from sessions s join users u on u.id = s.user_id where s.id = ${sessionId} and s.user_id = ${userId}`;
  return !!s?.ok;
}

async function levelFor(userId: string, id: string) {
  return asUser(userId, async (tx) => {
    const [r] = await tx<{ level: number; deleted: boolean }[]>`select app.resource_level(id) as level, deleted_at is not null as deleted from resources where id = ${id}`;
    return r && !r.deleted ? r.level : 0;
  });
}

const server = new Server<Ctx>({
  name: 'systohm-realtime',
  port: Number(process.env.REALTIME_PORT || 1234),
  debounce: 2000,
  maxDebounce: 10000,
  quiet: true,

  async onAuthenticate({ token, documentName, connectionConfig }) {
    const target = parseName(documentName);
    const t = verifyToken<{ u: string; s: string; d: string }>(token);
    if (!target || !t || t.d !== documentName) throw deny('Your link to this document has expired. Reload the page.');
    if (!(await sessionValid(t.s, t.u))) throw deny('Your session has ended. Sign in again.');
    if ((await currentEpoch(target.kind, target.id)) !== target.epoch) throw deny('stale');
    const level = await levelFor(t.u, target.id);
    if (level < 1) throw deny('You no longer have access to this item.');
    connectionConfig.readOnly = level < 3;
    if (process.env.REALTIME_DEBUG) console.log('[realtime] auth', documentName, t.u, 'level', level);
    const [u] = await sys<{ name: string }[]>`select app.display_name(${t.u}::uuid) as name`;
    return { userId: t.u, sessionId: t.s, name: u?.name ?? 'Someone', level, kind: target.kind, resourceId: target.id } satisfies Ctx;
  },

  async onLoadDocument({ document, documentName }) {
    const target = parseName(documentName)!;
    if (target.kind === 'doc') {
      const [d] = await sys<{ ydocState: Buffer | null; contentJson: unknown }[]>`select ydoc_state, content_json from documents where resource_id = ${target.id}`;
      if (d?.ydocState) Y.applyUpdate(document, new Uint8Array(d.ydocState));
      else if (d?.contentJson) Y.applyUpdate(document, Y.encodeStateAsUpdate(TiptapTransformer.toYdoc(d.contentJson, FIELD, exts)));
    } else {
      const [m] = await sys<{ ydocState: Buffer | null; snapshot: { nodes: { id: string }[]; edges: { id: string }[] } }[]>`select ydoc_state, snapshot from maps where resource_id = ${target.id}`;
      if (m?.ydocState) Y.applyUpdate(document, new Uint8Array(m.ydocState));
      else if (m?.snapshot) {
        const nodes = document.getMap('nodes'), edges = document.getMap('edges');
        document.transact(() => {
          for (const n of m.snapshot.nodes ?? []) nodes.set(n.id, n);
          for (const e of m.snapshot.edges ?? []) edges.set(e.id, e);
        });
      }
    }
    return document;
  },

  async onChange({ documentName, context, transactionOrigin }) {
    if (process.env.REALTIME_DEBUG) console.log('[realtime] change', documentName, context?.userId);
    if (!context?.userId || transactionOrigin === 'system') return;
    const m = editorsSinceStore.get(documentName) ?? new Map<string, number>();
    m.set(context.userId, (m.get(context.userId) ?? 0) + 1);
    editorsSinceStore.set(documentName, m);
  },

  async onStoreDocument({ document, documentName, lastContext }) {
    const target = parseName(documentName);
    const editors = editorsSinceStore.get(documentName);
    editorsSinceStore.delete(documentName);
    if (!target || !editors?.size) return; // nothing changed by a user since the last store
    const editorIds = [...editors.keys()];
    const actor = lastContext?.userId && editors.has(lastContext.userId) ? lastContext.userId : editorIds[editorIds.length - 1];
    const state = Buffer.from(Y.encodeStateAsUpdate(document));
    try {
      if (target.kind === 'doc') await storeDoc(target.id, document, state, actor, editorIds);
      else await storeMap(target.id, document, state, actor, editorIds);
    } catch (e) {
      // Typically a permission change or lock that happened during the session: the database refused the write.
      console.warn(`[realtime] store refused for ${documentName}:`, (e as Error).message);
      server.hocuspocus.closeConnections(documentName);
    }
  },
});

async function storeDoc(id: string, doc: Y.Doc, state: Buffer, actor: string, editors: string[]) {
  const json = TiptapTransformer.fromYdoc(doc, FIELD);
  const text = jsonToText(json);
  await asUser(actor, async (tx) => {
    const updated = await tx`update documents set ydoc_state = ${state}, content_json = ${tx.json(json as never)}, word_count = ${wordCount(text)},
                              last_edited_by = ${actor}, last_edited_at = now() where resource_id = ${id}`;
    if (updated.count === 0) throw new Error('document not writable');
    await tx`update resources set search_text = ${text.slice(0, 200000)}, updated_at = now(), updated_by = ${actor} where id = ${id}`;
    for (const u of editors) {
      await tx`insert into document_contributors(resource_id, user_id) values (${id}, ${u})
               on conflict (resource_id, user_id) do update set last_contributed = now(),
                 edit_sessions = document_contributors.edit_sessions + case when document_contributors.last_contributed < now() - interval '30 minutes' then 1 else 0 end`;
    }
    const [last] = await tx<{ createdAt: Date; n: number }[]>`select created_at, version_number as n from document_versions where resource_id = ${id} order by version_number desc limit 1`;
    if (!last || Date.now() - new Date(last.createdAt).getTime() > AUTO_VERSION_MINUTES * 60_000) {
      const vid = crypto.randomUUID();
      await tx`insert into document_versions(id, resource_id, version_number, kind, content_json, ydoc_state, created_by)
               values (${vid}, ${id}, ${(last?.n ?? 0) + 1}, 'auto', ${tx.json(json as never)}, ${state}, ${actor})`;
      const [r] = await tx<{ ownerGroupId: string | null; title: string }[]>`select owner_group_id, title from resources where id = ${id}`;
      const [recent] = await tx<{ n: number }[]>`select count(*)::int as n from activity_events where resource_id = ${id} and verb = 'edited' and actor_id = ${actor} and created_at > now() - interval '30 minutes'`;
      if (!recent?.n) await tx`select app.activity('edited', ${id}, ${r?.ownerGroupId ?? null}, ${`edited “${r?.title ?? 'a document'}”`}, ${tx.json({ editors } as never)})`;
      await tx`select app.audit('document.version_saved', ${id}, null, null, ${tx.json({ kind: 'auto', editors } as never)}, ${vid}, false, null)`;
    }
    await tx`select pg_notify('sc_events', ${JSON.stringify({ t: 'doc', r: id })})`;
  });
}

async function storeMap(id: string, doc: Y.Doc, state: Buffer, actor: string, editors: string[]) {
  const snapshot = { nodes: [...doc.getMap('nodes').values()], edges: [...doc.getMap('edges').values()] };
  const text = (snapshot.nodes as { data?: { label?: string; description?: string } }[]).map((n) => `${n.data?.label ?? ''} ${n.data?.description ?? ''}`).join('\n');
  await asUser(actor, async (tx) => {
    const updated = await tx`update maps set ydoc_state = ${state}, snapshot = ${tx.json(snapshot as never)}, updated_at = now() where resource_id = ${id}`;
    if (updated.count === 0) throw new Error('map not writable');
    await tx`update resources set search_text = ${text.slice(0, 100000)}, updated_at = now(), updated_by = ${actor} where id = ${id}`;
    const [recent] = await tx<{ n: number }[]>`select count(*)::int as n from activity_events where resource_id = ${id} and verb = 'edited' and created_at > now() - interval '30 minutes'`;
    if (!recent?.n) {
      const [r] = await tx<{ ownerGroupId: string | null; title: string }[]>`select owner_group_id, title from resources where id = ${id}`;
      await tx`select app.activity('edited', ${id}, ${r?.ownerGroupId ?? null}, ${`edited the map “${r?.title ?? ''}”`}, ${tx.json({ editors } as never)})`;
    }
  });
}

/* Re-authorise connections whenever permissions, locks or sessions change. */
async function listen() {
  const l = postgres(process.env.DATABASE_URL!, { max: 1 });
  await l.listen('sc_events', (raw) => {
    let e: { t?: string; r?: string; u?: string };
    try { e = JSON.parse(raw); } catch { return; }
    if (process.env.REALTIME_DEBUG) console.log('[realtime] event', raw, 'open documents', server.hocuspocus.documents.size);
    const hp = server.hocuspocus;
    if (e.t === 'perm' && !e.r) {
      // A group membership or role changed: every connection re-authenticates with fresh permissions.
      for (const name of hp.documents.keys()) hp.closeConnections(name);
      return;
    }
    if ((e.t === 'perm' || e.t === 'lock' || e.t === 'deleted' || e.t === 'restore') && e.r) {
      for (const name of hp.documents.keys()) {
        if (!name.includes(e.r)) continue;
        if (e.t === 'restore') editorsSinceStore.delete(name); // the restored text in the database wins over in-memory state
        hp.closeConnections(name);
      }
    }
    if (e.t === 'session' || e.t === 'user_status') {
      // A session was revoked or a user suspended: close every connection held by that user.
      for (const [name, d] of hp.documents) {
        for (const c of d.getConnections()) if ((c.context as Ctx).userId === e.u) { hp.closeConnections(name); break; }
      }
    }
  });
}

server.listen().then(() => { console.log(`[realtime] collaboration server listening on :${process.env.REALTIME_PORT || 1234}`); return listen(); });
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { await server.destroy(); process.exit(0); });
