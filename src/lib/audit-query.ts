import 'server-only';
import type { Tx } from './db';

export type AuditRow = { id: number; occurredAt: Date; actorId: string | null; actorName: string | null; eventType: string; security: boolean; resourceId: string | null;
  resourceTitle: string | null; groupCode: string | null; groupColor: string | null; oldValue: unknown; newValue: unknown; ip: string | null; hash: string };
export type AuditFilter = { type?: string; actor?: string; resource?: string; group?: string; from?: string; to?: string; security?: boolean; before?: number; limit?: number; q?: string };

const uuid = (s?: string) => (s && /^[0-9a-f-]{36}$/.test(s) ? s : null);
const day = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

/** Reads the audit trail as the user: row-level security decides which entries are visible (security.audit_view, resource managers, group leaders). */
export function queryAudit(tx: Tx, f: AuditFilter) {
  const type = f.type?.trim() ? `${f.type.trim().replace(/[%_\\]/g, '')}%` : null;
  const q = f.q?.trim() ? `%${f.q.trim().replace(/[%_\\]/g, '')}%` : null;
  return tx<AuditRow[]>`
    select a.id, a.occurred_at, a.actor_id, a.actor_name, a.event_type, a.security, a.resource_id, a.resource_title, g.code as group_code, g.color as group_color,
           a.old_value, a.new_value, a.ip, a.hash
      from audit_log a left join groups g on g.id = a.group_id
     where (${type}::text is null or a.event_type like ${type})
       and (${uuid(f.actor)}::uuid is null or a.actor_id = ${uuid(f.actor)}::uuid)
       and (${uuid(f.resource)}::uuid is null or a.resource_id = ${uuid(f.resource)}::uuid)
       and (${uuid(f.group)}::uuid is null or a.group_id = ${uuid(f.group)}::uuid)
       and (${day(f.from)}::date is null or a.occurred_at >= ${day(f.from)}::date)
       and (${day(f.to)}::date is null or a.occurred_at < ${day(f.to)}::date + 1)
       and (not ${f.security ?? false} or a.security)
       and (${f.before ?? null}::bigint is null or a.id < ${f.before ?? null}::bigint)
       and (${q}::text is null or a.resource_title ilike ${q} or a.actor_name ilike ${q} or a.event_type ilike ${q})
     order by a.id desc limit ${Math.min(f.limit ?? 100, 5000)}`;
}
