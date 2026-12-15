import 'server-only';
import type { Tx } from './db';
import type { Field, View } from './database-model';

export type SchemaEntryRow = { id: number; type: 'fields' | 'views'; at: string; by: string | null; summary: string; latest: boolean };

/** Field/view changes from the audit trail. Readable under RLS by people who manage the database. */
export async function schemaHistory(tx: Tx, id: string): Promise<SchemaEntryRow[]> {
  const rows = await tx<{ id: number; eventType: string; occurredAt: Date; actorName: string | null; oldValue: { fields?: Field[]; views?: View[] } | null; newValue: { fields?: Field[]; views?: View[]; restoredFrom?: number } | null }[]>`
    select id, event_type, occurred_at, actor_name, old_value, new_value from audit_log
     where resource_id = ${id} and event_type in ('database.fields_changed', 'database.views_changed') order by id desc limit 60`;
  const seen = new Set<string>();
  return rows.map((r) => {
    const type = r.eventType === 'database.fields_changed' ? 'fields' : 'views';
    const latest = !seen.has(type); seen.add(type);
    const before = (type === 'fields' ? r.oldValue?.fields : r.oldValue?.views) ?? [];
    const after = (type === 'fields' ? r.newValue?.fields : r.newValue?.views) ?? [];
    const added = after.filter((a) => !before.some((b) => b.id === a.id)).map((a) => a.name);
    const removed = before.filter((b) => !after.some((a) => a.id === b.id)).map((b) => b.name);
    const changed = after.filter((a) => { const b = before.find((x) => x.id === a.id); return b && JSON.stringify(a) !== JSON.stringify(b); }).map((a) => a.name);
    const moved = !added.length && !removed.length && !changed.length && before.map((b) => b.id).join() !== after.map((a) => a.id).join();
    const parts = [added.length && `added ${added.join(', ')}`, removed.length && `removed ${removed.join(', ')}`, changed.length && `changed ${changed.slice(0, 4).join(', ')}${changed.length > 4 ? '…' : ''}`, moved && 'reordered', r.newValue?.restoredFrom && 'restored an earlier version'].filter(Boolean);
    return { id: Number(r.id), type, at: r.occurredAt.toISOString(), by: r.actorName, summary: parts.join('; ') || 'no visible difference', latest };
  });
}
