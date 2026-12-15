import 'server-only';
import type { Tx } from './db';

export const DECISION_STATUS: Record<string, { label: string; tone: 'neutral' | 'info' | 'accent' | 'ochre' | 'primary' | 'success' | 'danger' }> = {
  draft: { label: 'Draft', tone: 'neutral' }, consultation: { label: 'In consultation', tone: 'info' }, voting: { label: 'Voting open', tone: 'accent' },
  approved: { label: 'Approved', tone: 'success' }, rejected: { label: 'Rejected', tone: 'danger' }, superseded: { label: 'Superseded', tone: 'neutral' },
  amended: { label: 'Amended', tone: 'ochre' }, withdrawn: { label: 'Withdrawn', tone: 'neutral' },
};
export const DECISION_TYPES: Record<string, string> = { informal: 'Informal agreement', group: 'Working Group decision', mc: 'Management Committee decision', core_group: 'Core Group decision' };

export type DecisionRow = {
  id: string; code: string; title: string; decisionType: string; decisionStatus: string; decidedOn: string | null; groupCode: string | null; groupColor: string | null;
  proposedByName: string | null; ownerName: string | null; votingClosesAt: Date | null; updatedAt: Date; openTasks: number; level: number;
};

export async function listDecisions(tx: Tx, f: { groupId?: string; status?: string; type?: string; q?: string; limit?: number } = {}) {
  const q = f.q?.trim() || null;
  return tx<DecisionRow[]>`
    select r.id, 'DEC-' || to_char(r.created_at, 'YYYY') || '-' || upper(left(r.id::text, 4)) as code, r.title, d.decision_type, d.decision_status, d.decided_on::text,
           g.code as group_code, g.color as group_color, app.display_name(d.proposed_by_user) as proposed_by_name, app.display_name(d.implementation_owner_id) as owner_name,
           d.voting_closes_at, r.updated_at, app.resource_level(r.id) as level,
           (select count(*)::int from tasks t join resources tr on tr.id = t.resource_id join resource_links l on l.to_id = tr.id and l.from_id = r.id
             where t.task_status <> 'completed' and tr.deleted_at is null) as open_tasks
      from decisions d join resources r on r.id = d.resource_id left join groups g on g.id = r.owner_group_id
     where r.deleted_at is null
       and (${f.groupId ?? null}::uuid is null or r.owner_group_id = ${f.groupId ?? null}::uuid or d.proposed_by_group = ${f.groupId ?? null}::uuid)
       and (${f.status ?? null}::text is null or d.decision_status = ${f.status ?? null})
       and (${f.type ?? null}::text is null or d.decision_type = ${f.type ?? null})
       and (${q}::text is null or r.search_vector @@ websearch_to_tsquery('english', ${q}) or r.title ilike ${'%' + (q ?? '') + '%'})
     order by coalesce(d.decided_on, r.created_at::date) desc, r.created_at desc limit ${f.limit ?? 200}`;
}

export function decisionCode(id: string, createdAt: Date) { return `DEC-${createdAt.getUTCFullYear()}-${id.slice(0, 4).toUpperCase()}`; }
