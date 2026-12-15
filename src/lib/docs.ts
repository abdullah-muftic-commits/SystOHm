import 'server-only';
import type { Tx } from './db';
import { canGroup, type CurrentUser } from './auth';
import { getSettings } from './settings';

/** Who may formally approve a document: the owning group's approvers (leaders by default), people given approval rights, or the manager of a non-group document. */
export async function mayApprove(tx: Tx, u: CurrentUser, id: string) {
  const [r] = await tx<{ ownerGroupId: string | null; level: number; grantApprove: boolean }[]>`
    select r.owner_group_id, app.resource_level(r.id) as level,
           exists (select 1 from resource_grants g where g.resource_id = r.id and g.user_id = ${u.id} and g.can_approve and (g.expires_at is null or g.expires_at > now())) as grant_approve
      from resources r where r.id = ${id}`;
  if (!r || r.level < 1) return false;
  if (r.grantApprove) return true;
  // Configurable in Administration → Content & workflows.
  const who = (await getSettings()).approval_workflow.approvers;
  if (who === 'document_managers' && r.level >= 4) return true;
  if (r.ownerGroupId) {
    if (canGroup(u, r.ownerGroupId, 'group.approve_documents')) return true;
    if (who === 'group_leaders_and_coordinators' && u.coordinatorAccess.some((c) => c.groupId === r.ownerGroupId && c.level === 'full')) return true;
    return false;
  }
  return r.level >= 4;
}

/** Stable, readable colour for a collaborator's caret. */
export function caretColor(id: string) {
  const palette = ['#C8643B', '#1F7A6B', '#B98A23', '#7A5A9A', '#C2477A', '#3F6E9A', '#5F8A4B', '#A0522D'];
  let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}
