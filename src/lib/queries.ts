import 'server-only';
import type { Tx } from './db';

/* Shared read queries. All are executed inside asUser(), so row-level security filters every result. */

export type TaskRow = {
  id: string; title: string; taskStatus: string; priority: string; dueDate: string | null; responsibleId: string | null; responsibleName: string | null;
  groupCode: string | null; groupColor: string | null; ownerGroupId: string | null; projectId: string | null; projectTitle: string | null;
  completedAt: Date | null; assignees: { id: string; name: string }[]; checklistTotal: number; checklistDone: number; startDate: string | null;
  deliverableId: string | null; level: number; sortOrder: number; description: string | null;
};

export async function listTasks(tx: Tx, f: { userId?: string; groupId?: string; projectId?: string; deliverableId?: string; includeDone?: boolean; crossGroup?: boolean; overdueBefore?: string; limit?: number | null } = {}) {
  return tx<TaskRow[]>`
    select r.id, r.title, r.description, t.task_status, t.priority, t.due_date::text, t.start_date::text, t.responsible_id, app.display_name(t.responsible_id) as responsible_name,
           g.code as group_code, g.color as group_color, r.owner_group_id, r.project_id, pr.title as project_title, t.completed_at, t.deliverable_id, t.sort_order,
           coalesce((select json_agg(json_build_object('id', a.user_id, 'name', app.display_name(a.user_id))) from task_assignees a where a.task_id = r.id), '[]') as assignees,
           jsonb_array_length(t.checklist) as checklist_total,
           (select count(*) from jsonb_array_elements(t.checklist) e where (e->>'done')::boolean)::int as checklist_done,
           app.resource_level(r.id) as level
      from tasks t join resources r on r.id = t.resource_id
      left join groups g on g.id = r.owner_group_id
      left join resources pr on pr.id = r.project_id
     where r.deleted_at is null and r.archived_at is null
       and (${f.userId ?? null}::uuid is null or t.responsible_id = ${f.userId ?? null}::uuid or exists (select 1 from task_assignees a where a.task_id = r.id and a.user_id = ${f.userId ?? null}::uuid))
       and (${f.groupId ?? null}::uuid is null or r.owner_group_id = ${f.groupId ?? null}::uuid)
       and (${f.projectId ?? null}::uuid is null or r.project_id = ${f.projectId ?? null}::uuid)
       and (${f.deliverableId ?? null}::uuid is null or t.deliverable_id = ${f.deliverableId ?? null}::uuid)
       and (${f.includeDone ?? false} or t.task_status <> 'completed')
       and (${f.overdueBefore ?? null}::date is null or t.due_date < ${f.overdueBefore ?? null}::date)
       and (not ${f.crossGroup ?? false} or r.visibility in ('selected_groups','action'))
     order by (t.task_status = 'completed'), t.due_date nulls last, t.sort_order, r.created_at
     limit ${f.limit === undefined ? 500 : f.limit}`;
}

export type MeetingRow = {
  id: string; title: string; meetingType: string; startsAt: Date | null; endsAt: Date | null; allDay: boolean; location: string | null; videoUrl: string | null;
  groupCode: string | null; groupColor: string | null; meetingStatus: string; rsvp: string | null; participantCount: number;
};
export async function listMeetings(tx: Tx, userId: string, f: { from?: Date; to?: Date; groupId?: string; mine?: boolean; confirmed?: boolean; limit?: number } = {}) {
  return tx<MeetingRow[]>`
    select r.id, r.title, m.meeting_type, m.starts_at, m.ends_at, m.all_day, m.location, m.video_url, m.meeting_status,
           g.code as group_code, g.color as group_color,
           (select rsvp from meeting_participants p where p.meeting_id = r.id and p.user_id = ${userId}) as rsvp,
           (select count(*)::int from meeting_participants p where p.meeting_id = r.id) as participant_count
      from meetings m join resources r on r.id = m.resource_id left join groups g on g.id = r.owner_group_id
     where r.deleted_at is null and m.meeting_status <> 'cancelled'
       and (${f.from ?? null}::timestamptz is null or coalesce(m.ends_at, m.starts_at) >= ${f.from ?? null}::timestamptz)
       and (${f.to ?? null}::timestamptz is null or m.starts_at < ${f.to ?? null}::timestamptz)
       and (${f.groupId ?? null}::uuid is null or r.owner_group_id = ${f.groupId ?? null}::uuid or exists (select 1 from resource_groups rg where rg.resource_id = r.id and rg.group_id = ${f.groupId ?? null}::uuid))
       and (not ${f.mine ?? false} or exists (select 1 from meeting_participants p where p.meeting_id = r.id and p.user_id = ${userId}))
       and (not ${f.confirmed ?? false} or (m.starts_at >= now() and m.meeting_type <> 'deadline'
            and exists (select 1 from meeting_participants p where p.meeting_id = r.id and p.user_id = ${userId} and p.rsvp = 'yes')))
     order by m.starts_at nulls last limit ${f.limit ?? 200}`;
}

export type ResourceListRow = {
  id: string; kind: string; title: string; description: string | null; status: string; category: string | null; tags: string[]; visibility: string;
  updatedAt: Date; createdAt: Date; createdBy: string | null; createdByName: string | null; updatedByName: string | null; groupCode: string | null; groupColor: string | null;
  ownerGroupId: string | null; locked: boolean; pinned: boolean; sharedGroups: string[] | null; mime: string | null; size: number | null; versionCount: number | null;
};
export async function listResources(tx: Tx, f: { kinds: string[]; groupId?: string; includeShared?: boolean; parentId?: string | null; category?: string; status?: string;
  projectId?: string; limit?: number; order?: 'updated' | 'title'; deleted?: boolean; tag?: string; createdBy?: string }) {
  return tx<ResourceListRow[]>`
    select r.id, r.kind::text, r.title, r.description, r.status, r.category, r.tags, r.visibility::text, r.updated_at, r.created_at, r.created_by,
           app.display_name(r.created_by) as created_by_name, app.display_name(r.updated_by) as updated_by_name, g.code as group_code, g.color as group_color,
           r.owner_group_id, r.locked, r.pinned,
           (select array_agg(g2.code order by g2.sort_order) from resource_groups rg join groups g2 on g2.id = rg.group_id where rg.resource_id = r.id) as shared_groups,
           fv.mime_type as mime, fv.size_bytes as size,
           case when r.kind = 'file' then (select count(*)::int from file_versions v where v.resource_id = r.id)
                when r.kind = 'document' then (select count(*)::int from document_versions v where v.resource_id = r.id) end as version_count
      from resources r left join groups g on g.id = r.owner_group_id
      left join files f on f.resource_id = r.id left join file_versions fv on fv.id = f.current_version_id
     where r.kind::text = any(${f.kinds})
       and (case when ${f.deleted ?? false} then r.deleted_at is not null else r.deleted_at is null end)
       and (${f.groupId ?? null}::uuid is null or r.owner_group_id = ${f.groupId ?? null}::uuid
            or (${f.includeShared ?? false} and exists (select 1 from resource_groups rg where rg.resource_id = r.id and rg.group_id = ${f.groupId ?? null}::uuid)))
       and (${f.parentId === undefined} or r.parent_id is not distinct from ${f.parentId ?? null}::uuid)
       and (${f.category ?? null}::text is null or r.category = ${f.category ?? null})
       and (${f.status ?? null}::text is null or r.status = ${f.status ?? null})
       and (${f.projectId ?? null}::uuid is null or r.project_id = ${f.projectId ?? null}::uuid)
       and (${f.tag ?? null}::text is null or ${f.tag ?? null} = any(r.tags))
       and (${f.createdBy ?? null}::uuid is null or r.created_by = ${f.createdBy ?? null}::uuid)
     order by r.pinned desc, case when ${f.order ?? 'updated'} = 'title' then lower(r.title) end asc, r.updated_at desc
     limit ${f.limit ?? 300}`;
}

export type ActivityRow = { id: number; actorId: string | null; actorName: string | null; verb: string; resourceId: string | null; resourceKind: string | null;
  resourceTitle: string | null; groupCode: string | null; groupColor: string | null; summary: string; createdAt: Date };
export async function listActivity(tx: Tx, f: { groupId?: string; since?: Date; limit?: number; actorId?: string; verb?: string; resourceId?: string; groupIds?: string[]; until?: Date; kind?: string } = {}) {
  return tx<ActivityRow[]>`
    select a.id, a.actor_id, app.display_name(a.actor_id) as actor_name, a.verb, a.resource_id, r.kind::text as resource_kind, r.title as resource_title,
           g.code as group_code, g.color as group_color, a.summary, a.created_at
      from activity_events a left join resources r on r.id = a.resource_id left join groups g on g.id = a.group_id
     where (${f.groupId ?? null}::uuid is null or a.group_id = ${f.groupId ?? null}::uuid)
       and (${f.groupIds ?? null}::uuid[] is null or a.group_id = any(${f.groupIds ?? null}::uuid[]) or a.group_id is null)
       and (${f.since ?? null}::timestamptz is null or a.created_at > ${f.since ?? null}::timestamptz)
       and (${f.until ?? null}::timestamptz is null or a.created_at <= ${f.until ?? null}::timestamptz)
       and (${f.actorId ?? null}::uuid is null or a.actor_id = ${f.actorId ?? null}::uuid)
       and (${f.verb ?? null}::text is null or a.verb = ${f.verb ?? null})
       and (${f.kind ?? null}::text is null or r.kind::text = ${f.kind ?? null})
       and (${f.resourceId ?? null}::uuid is null or a.resource_id = ${f.resourceId ?? null}::uuid)
     order by a.created_at desc limit ${f.limit ?? 50}`;
}

export type RequestRow = { id: string; title: string; requestStatus: string; priority: string; dueDate: string | null; requestingCode: string; requestingColor: string; requestingGroupId: string;
  targets: { id: string; code: string; color: string; status: string }[]; messageCount: number; createdAt: Date; createdByName: string | null; requestType: string; myRole: string | null };
export async function listRequests(tx: Tx, userId: string, f: { open?: boolean; groupId?: string; mine?: boolean; responder?: boolean; limit?: number | null } = {}) {
  return tx<RequestRow[]>`
    select r.id, r.title, c.request_status, c.priority, c.due_date::text, c.request_type, c.requesting_group_id, gq.code as requesting_code,
           (select count(*)::int from messages m where m.channel_id = c.channel_id and m.deleted_at is null) as message_count, gq.color as requesting_color, r.created_at,
           app.display_name(r.created_by) as created_by_name,
           coalesce((select json_agg(json_build_object('id', g.id, 'code', g.code, 'color', g.color, 'status', t.response_status) order by g.sort_order)
                       from collab_request_targets t join groups g on g.id = t.group_id where t.request_id = r.id), '[]') as targets,
           (select string_agg(p.side, ',') from collab_request_people p where p.request_id = r.id and p.user_id = ${userId}) as my_role
      from collab_requests c join resources r on r.id = c.resource_id join groups gq on gq.id = c.requesting_group_id
     where r.deleted_at is null
       and (not ${f.open ?? false} or c.request_status not in ('completed','declined','cancelled'))
       and (${f.groupId ?? null}::uuid is null or c.requesting_group_id = ${f.groupId ?? null}::uuid
            or exists (select 1 from collab_request_targets t where t.request_id = r.id and t.group_id = ${f.groupId ?? null}::uuid))
       and (not ${f.mine ?? false} or exists (select 1 from collab_request_people p where p.request_id = r.id and p.user_id = ${userId}))
       and (not ${f.responder ?? false} or (c.request_status in ('open','acknowledged','awaiting_input')
            and exists (select 1 from collab_request_people p where p.request_id = r.id and p.user_id = ${userId} and p.side = 'responder')))
     order by (c.request_status in ('completed','declined','cancelled')), c.due_date nulls last, r.created_at desc
     limit ${f.limit === undefined ? 200 : f.limit}`;
}

export type AnnouncementRow = { id: string; title: string; body: string; importance: string; publishedAt: Date | null; requiresAck: boolean; acked: boolean;
  authorName: string | null; groupCode: string | null; groupColor: string | null; ackCount: number; archivedAt: Date | null; publishAt: Date };
export async function listAnnouncements(tx: Tx, userId: string, f: { groupId?: string; includeArchived?: boolean; pendingAck?: boolean; limit?: number | null; includeScheduled?: boolean } = {}) {
  return tx<AnnouncementRow[]>`
    select r.id, r.title, a.body, a.importance, a.published_at, a.publish_at, a.requires_ack, r.archived_at,
           exists (select 1 from announcement_acks k where k.announcement_id = r.id and k.user_id = ${userId}) as acked,
           (select count(*)::int from announcement_acks k where k.announcement_id = r.id) as ack_count,
           app.display_name(r.created_by) as author_name, g.code as group_code, g.color as group_color
      from announcements a join resources r on r.id = a.resource_id left join groups g on g.id = r.owner_group_id
     where r.deleted_at is null
       and (a.published_at is not null or (${f.includeScheduled ?? false} and app.can_edit(r.id)))
       and (a.expires_at is null or a.expires_at > now() or ${f.includeArchived ?? false})
       and (${f.includeArchived ?? false} or r.archived_at is null)
       and (${f.groupId ?? null}::uuid is null or r.owner_group_id = ${f.groupId ?? null}::uuid or exists (select 1 from resource_groups rg where rg.resource_id = r.id and rg.group_id = ${f.groupId ?? null}::uuid))
       and (cardinality(a.target_role_keys) = 0 or r.created_by = ${userId} or exists (select 1 from user_roles ur join roles ro on ro.id = ur.role_id where ur.user_id = ${userId} and ro.key = any(a.target_role_keys)))
       and (not ${f.pendingAck ?? false} or (a.requires_ack and not exists (
             select 1 from announcement_acks k where k.announcement_id = r.id and k.user_id = ${userId})))
     order by coalesce(a.published_at, a.publish_at) desc limit ${f.limit === undefined ? 50 : f.limit}`;
}

export async function groupBySlug(tx: Tx, slug: string) {
  const [g] = await tx<{ id: string; slug: string; kind: string; code: string; name: string; description: string | null; objectives: string | null; color: string;
    icon: string | null; settings: Record<string, unknown>; archivedAt: Date | null }[]>`
    select id, slug, kind::text, code, name, description, objectives, color, icon, settings, archived_at from groups where slug = ${slug}`;
  return g ?? null;
}

export async function groupMembers(tx: Tx, groupId: string) {
  return tx<{ userId: string; name: string; role: string; institution: string | null; country: string | null; responsibilities: string | null; expertise: string[]; joinedAt: Date }[]>`
    select m.user_id, app.display_name(m.user_id) as name, m.role::text, d.institution, d.country, coalesce(m.responsibilities, d.responsibilities) as responsibilities, d.expertise, m.joined_at
      from group_memberships m left join member_directory d on d.id = m.user_id
     where m.group_id = ${groupId}
     order by case m.role when 'leader' then 0 when 'co_leader' then 1 when 'member' then 2 else 3 end, d.full_name`;
}

export { TASK_STATUS, REQUEST_STATUS, DOC_STATUS, MEETING_TYPES } from './labels';
