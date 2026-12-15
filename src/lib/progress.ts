import 'server-only';
import type { Tx } from './db';

export type Progress = { percent: number; method: string; basis: string; done: number; total: number };

/**
 * Transparent progress calculation for deliverables:
 *  - tasks:      completed linked tasks ÷ all linked tasks (visible to the viewer)
 *  - milestones: achieved linked milestones ÷ all linked milestones
 *  - manual:     value entered by the responsible leader
 * The basis string is shown next to every progress bar.
 */
export async function deliverableProgress(tx: Tx, ids: string[]): Promise<Record<string, Progress>> {
  if (!ids.length) return {};
  const rows = await tx<{ id: string; method: string; manual: number | null; tDone: number; tTotal: number; mDone: number; mTotal: number }[]>`
    select d.resource_id as id, d.progress_method as method, d.manual_progress as manual,
           (select count(*)::int from tasks t join resources r on r.id = t.resource_id where t.deliverable_id = d.resource_id and r.deleted_at is null and t.task_status = 'completed') as t_done,
           (select count(*)::int from tasks t join resources r on r.id = t.resource_id where t.deliverable_id = d.resource_id and r.deleted_at is null) as t_total,
           (select count(*)::int from milestones m join resources r on r.id = m.resource_id where m.deliverable_id = d.resource_id and r.deleted_at is null and m.achieved_at is not null) as m_done,
           (select count(*)::int from milestones m join resources r on r.id = m.resource_id where m.deliverable_id = d.resource_id and r.deleted_at is null) as m_total
      from deliverables d where d.resource_id = any(${ids}::uuid[])`;
  const out: Record<string, Progress> = {};
  for (const r of rows) {
    if (r.method === 'manual') out[r.id] = { percent: r.manual ?? 0, method: 'manual', basis: 'Entered manually by the responsible leader', done: 0, total: 0 };
    else if (r.method === 'milestones') out[r.id] = { percent: r.mTotal ? Math.round((100 * r.mDone) / r.mTotal) : 0, method: 'milestones', basis: `${r.mDone} of ${r.mTotal} linked milestones achieved`, done: r.mDone, total: r.mTotal };
    else out[r.id] = { percent: r.tTotal ? Math.round((100 * r.tDone) / r.tTotal) : 0, method: 'tasks', basis: `${r.tDone} of ${r.tTotal} linked tasks completed`, done: r.tDone, total: r.tTotal };
  }
  return out;
}
