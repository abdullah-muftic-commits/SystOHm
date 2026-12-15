import 'server-only';
import type { Tx } from './db';
import { getResource, type ResourceRow } from './resources';
import { TITLE_FIELD, cleanView, VIEW_TYPES, type Field, type View, type DbRecord, type Lookups } from './database-model';

export type DatabaseData = {
  r: ResourceRow; icon: string | null; fields: Field[]; views: View[]; version: number; records: DbRecord[]; lookups: Lookups; truncated: boolean;
  relationTargets: Record<string, { id: string; title: string }[]>;
};

/**
 * Loads a database with its records and the labels needed to display references.
 * All lookups run under the viewer's row-level security: a person, file, group or related record the viewer may not
 * see is shown as "restricted" and never named.
 */
export async function loadDatabase(tx: Tx, id: string, limit = 2000): Promise<DatabaseData | null> {
  const r = await getResource(tx, id, 'database');
  if (!r || r.deletedAt) return null;
  const [db] = await tx<{ icon: string | null; fields: Field[]; views: View[]; version: number }[]>`select icon, fields, views, version from databases where resource_id = ${id}`;
  if (!db) return null;
  const rows = await tx<{ id: string; values: Record<string, unknown>; position: number; createdAt: Date; updatedAt: Date; createdBy: string | null; updatedBy: string | null }[]>`
    select id, values, position, created_at, updated_at, app.display_name(created_by) as created_by, app.display_name(updated_by) as updated_by
      from db_records where database_id = ${id} order by position, created_at limit ${limit + 1}`;
  const truncated = rows.length > limit;
  const records: DbRecord[] = rows.slice(0, limit).map((x) => ({ ...x, createdAt: x.createdAt.toISOString(), updatedAt: x.updatedAt.toISOString() }));

  const collect = (type: string) => {
    const s = new Set<string>();
    for (const f of db.fields.filter((x) => x.type === type)) for (const rec of records) for (const v of (rec.values[f.id] as string[] | undefined) ?? []) s.add(v);
    return [...s];
  };
  const people = collect('member'), files = collect('file'), groups = collect('group');
  const relIds = new Set<string>();
  for (const f of db.fields.filter((x) => x.type === 'relation')) for (const rec of records) for (const v of (rec.values[f.id] as string[] | undefined) ?? []) relIds.add(v);

  const [pl, fl, gl, rl] = await Promise.all([
    people.length ? tx<{ id: string; name: string | null }[]>`select u::text as id, app.display_name(u) as name from unnest(${people}::uuid[]) as t(u) where app.can_see_user(u)` : [],
    files.length ? tx<{ id: string; title: string }[]>`select id, title from resources where id = any(${files}::uuid[]) and kind = 'file' and deleted_at is null` : [],
    groups.length ? tx<{ id: string; code: string; color: string }[]>`select id, code, color from groups where id = any(${groups}::uuid[])` : [],
    relIds.size ? tx<{ id: string; title: string }[]>`select id, coalesce(values->>${TITLE_FIELD}, 'Untitled') as title from db_records where id = any(${[...relIds]}::uuid[])` : [],
  ]);
  const lookups: Lookups = {
    people: Object.fromEntries(pl.filter((p) => p.name).map((p) => [p.id, p.name!])),
    files: Object.fromEntries(fl.map((f) => [f.id, f.title])),
    groups: Object.fromEntries(gl.map((g) => [g.id, { code: g.code, color: g.color }])),
    records: { ...Object.fromEntries(rl.map((x) => [x.id, x.title])), ...Object.fromEntries(records.map((x) => [x.id, String(x.values[TITLE_FIELD] ?? 'Untitled')])) },
  };

  // Candidate records for relation pickers (titles only, limited, and only from databases the viewer can open).
  const relationTargets: Record<string, { id: string; title: string }[]> = {};
  for (const f of db.fields.filter((x) => x.type === 'relation')) {
    const target = f.relationDb ?? id;
    if (relationTargets[target]) continue;
    relationTargets[target] = target === id
      ? records.map((x) => ({ id: x.id, title: String(x.values[TITLE_FIELD] ?? 'Untitled') }))
      : await tx<{ id: string; title: string }[]>`select id, coalesce(values->>${TITLE_FIELD}, 'Untitled') as title from db_records where database_id = ${target} order by position limit 500`;
  }
  // Views stored by older versions, imports or scripts may miss properties: normalise them before use.
  const views = (Array.isArray(db.views) ? db.views : []).map((v) => cleanView(v, db.fields));
  if (!views.length) views.push(cleanView({ id: 'default', name: VIEW_TYPES.table.label, type: 'table' } as View, db.fields));
  return { r, icon: db.icon, fields: db.fields, views, version: db.version, records, lookups, truncated, relationTargets };
}
