'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireMember } from '@/lib/auth';
import { asUser, type Tx } from '@/lib/db';
import { run, str, optStr, UserError } from '@/lib/action';
import { createResource, requireLevel } from '@/lib/resources';
import { audit, activity, broadcast } from '@/lib/events';
import { MAP_TEMPLATES, MAP_TYPES, mapText, type MapSnapshot } from '@/lib/map-model';

const Pos = z.object({ x: z.number().finite(), y: z.number().finite() });
const Node = z.object({
  id: z.string().min(1).max(80), type: z.enum(['variable', 'stakeholder', 'loop', 'note', 'frame']), position: Pos,
  width: z.number().positive().max(5000).optional(), height: z.number().positive().max(5000).optional(),
  data: z.object({ label: z.string().max(300), description: z.string().max(4000).optional(), color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
    loopType: z.enum(['reinforcing', 'balancing']).optional(), sector: z.enum(['human', 'animal', 'environment', 'other']).optional(), link: z.string().max(500).optional(),
    influence: z.number().optional(), interest: z.number().optional() }),
});
const Edge = z.object({ id: z.string().min(1).max(80), source: z.string().max(80), target: z.string().max(80), sourceHandle: z.string().max(20).nullish(), targetHandle: z.string().max(20).nullish(),
  type: z.enum(['causal', 'relation']).optional(), data: z.object({ polarity: z.enum(['+', '-', '']).optional(), delay: z.boolean().optional(), label: z.string().max(200).optional(), strength: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional() }).optional() });
const Snapshot = z.object({ nodes: z.array(Node).max(2000), edges: z.array(Edge).max(5000) });

/** Validates untrusted map JSON (imports, version saves) so only the known shape is ever stored. */
function parseSnapshot(raw: unknown): MapSnapshot {
  const r = Snapshot.safeParse(raw);
  if (!r.success) throw new UserError('This file is not a valid SystOHm map.');
  const ids = new Set(r.data.nodes.map((n) => n.id));
  return { nodes: r.data.nodes as MapSnapshot['nodes'], edges: r.data.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) as MapSnapshot['edges'] };
}

export async function createMap(fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const title = str(fd, 'title');
    if (!title) throw new UserError('Give the map a title.');
    const tplKey = str(fd, 'template');
    let tpl = MAP_TEMPLATES[tplKey] ?? MAP_TEMPLATES.blank;
    if (tplKey.startsWith('db:')) {
      // Template saved by an administrator: re-validate before use, like any imported map.
      const [row] = await asUser(u.id, (tx) => tx<{ content: { mapType?: string } }[]>`select content from templates where key = ${tplKey.slice(3)} and kind = 'map' and archived_at is null`);
      if (!row) throw new UserError('This template is no longer available.');
      const snap = parseSnapshot(row.content);
      tpl = { label: '', description: '', type: MAP_TYPES[row.content.mapType ?? ''] ? row.content.mapType! : 'system', build: () => snap };
    }
    const type = MAP_TYPES[str(fd, 'map_type')] ? str(fd, 'map_type') : tpl.type;
    const groupId = optStr(fd, 'group_id');
    const vis = ['private', 'group', 'action'].includes(str(fd, 'visibility')) ? str(fd, 'visibility') : groupId ? 'group' : 'private';
    if (groupId && !u.groups.some((g) => g.groupId === groupId && g.role !== 'observer')) throw new UserError('You can only create maps in groups you belong to.');
    const snap = tpl.build();
    const id = await asUser(u.id, async (tx) => {
      const id = await createResource(tx, u.id, { kind: 'map', title, description: optStr(fd, 'description'), ownerGroupId: groupId, visibility: vis as 'private' | 'group' | 'action',
        category: 'Systems thinking tools', searchText: mapText(snap) });
      await tx`insert into maps(resource_id, map_type, snapshot) values (${id}, ${type}, ${tx.json(snap as never)})`;
      await audit(tx, 'map.created', { resourceId: id, groupId, new: { title, type, template: str(fd, 'template') || 'blank' } });
      await activity(tx, 'created', id, groupId, `created the systems map “${title}”`);
      return id;
    });
    redirect(`/maps/${id}`);
  });
}

async function replaceState(tx: Tx, id: string, snap: MapSnapshot) {
  await tx`update maps set snapshot = ${tx.json(snap as never)}, ydoc_state = null, collab_epoch = collab_epoch + 1, updated_at = now() where resource_id = ${id}`;
  await tx`update resources set search_text = ${mapText(snap).slice(0, 100000)}, updated_at = now(), updated_by = app.uid() where id = ${id}`;
  await broadcast(tx, { t: 'restore', r: id });
}

export async function saveMapVersion(id: string, name: string, snapshot: unknown) {
  return run(async () => {
    const u = await requireMember();
    const snap = parseSnapshot(snapshot);
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 3, 'map');
      await tx`insert into map_versions(resource_id, name, snapshot, created_by) values (${id}, ${name.trim().slice(0, 120) || null}, ${tx.json(snap as never)}, ${u.id})`;
      await audit(tx, 'map.version_saved', { resourceId: id, new: { name, nodes: snap.nodes.length, edges: snap.edges.length } });
    });
  }, 'Version saved');
}

export async function restoreMapVersion(id: string, versionId: string) {
  return run(async () => {
    const u = await requireMember();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'map');
      const [v] = await tx<{ snapshot: unknown; name: string | null; createdAt: Date }[]>`select snapshot, name, created_at from map_versions where id = ${versionId} and resource_id = ${id}`;
      if (!v) throw new UserError('Version not found.');
      const [cur] = await tx<{ snapshot: unknown }[]>`select snapshot from maps where resource_id = ${id}`;
      // Keep the state being replaced, so a restore can itself be undone.
      await tx`insert into map_versions(resource_id, name, snapshot, created_by) values (${id}, ${'Before restore'}, ${tx.json(cur.snapshot as never)}, ${u.id})`;
      await replaceState(tx, id, parseSnapshot(v.snapshot));
      await audit(tx, 'map.version_restored', { resourceId: id, new: { versionId, name: v.name } });
      await activity(tx, 'updated', id, r.ownerGroupId, `restored an earlier version of “${r.title}”`);
    });
  }, 'Version restored');
}

export async function importMapJson(id: string, json: string) {
  return run(async () => {
    const u = await requireMember();
    if (json.length > 5_000_000) throw new UserError('The file is too large.');
    let raw: unknown;
    try { raw = JSON.parse(json); } catch { throw new UserError('The file is not valid JSON.'); }
    const snap = parseSnapshot((raw as { snapshot?: unknown })?.snapshot ?? raw);
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 3, 'map');
      const [cur] = await tx<{ snapshot: unknown }[]>`select snapshot from maps where resource_id = ${id}`;
      await tx`insert into map_versions(resource_id, name, snapshot, created_by) values (${id}, ${'Before import'}, ${tx.json(cur.snapshot as never)}, ${u.id})`;
      await replaceState(tx, id, snap);
      await audit(tx, 'map.imported', { resourceId: id, new: { nodes: snap.nodes.length, edges: snap.edges.length } });
    });
  }, 'Map imported');
}

export async function setMapType(id: string, type: string) {
  return run(async () => {
    const u = await requireMember();
    if (!MAP_TYPES[type]) throw new UserError('Unknown map type.');
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 3, 'map');
      await tx`update maps set map_type = ${type} where resource_id = ${id}`;
      await audit(tx, 'map.type_changed', { resourceId: id, new: { type } });
    });
  });
}
