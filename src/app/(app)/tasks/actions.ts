'use server';
import { revalidatePath } from 'next/cache';
import { addDays, addMonths, addWeeks, format } from 'date-fns';
import { requireMember, requireUser, canGroup, type CurrentUser } from '@/lib/auth';
import { asUser, type Tx } from '@/lib/db';
import { run, str, optStr, list, UserError } from '@/lib/action';
import { createResource, requireLevel, type Visibility } from '@/lib/resources';
import { audit, activity, notify, broadcast } from '@/lib/events';
import { getSettings } from '@/lib/settings';

const RECUR = ['weekly', 'biweekly', 'monthly', 'quarterly'] as const;
const dateOrNull = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** Members may always assign themselves; assigning others in a group needs the group's “assign tasks” permission. */
function checkAssign(u: CurrentUser, groupId: string | null, people: string[]) {
  const others = people.filter((p) => p !== u.id);
  if (!others.length || !groupId) return;
  if (!canGroup(u, groupId, 'group.assign_tasks') && !u.coordinatorAccess.some((c) => c.groupId === groupId && c.level === 'full'))
    throw new UserError('Only group leaders (or members with the “assign tasks” permission) can assign tasks to other people. You can assign yourself.');
}

async function validStatus(s: string) {
  const st = await getSettings();
  if (!st.task_statuses.items.some((x) => x.key === s)) throw new UserError('Unknown status.');
}

export async function createTask(fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const groupId = optStr(fd, 'group_id');
    const assignees = [...new Set(list(fd, 'assignees'))];
    const responsible = optStr(fd, 'responsible_id') ?? assignees[0] ?? u.id;
    checkAssign(u, groupId, [...assignees, responsible]);
    const status = optStr(fd, 'status') ?? 'planned';
    await validStatus(status);
    const recurrence = optStr(fd, 'recurrence');
    if (recurrence && !RECUR.includes(recurrence as never)) throw new UserError('Unknown recurrence.');
    const id = await asUser(u.id, async (tx) => {
      const visibility = (optStr(fd, 'visibility') ?? (groupId ? 'group' : 'private')) as Visibility;
      const parent = optStr(fd, 'parent_task_id');
      const id = await createResource(tx, u.id, {
        kind: 'task', title: str(fd, 'title'), description: optStr(fd, 'description'), ownerGroupId: groupId, projectId: optStr(fd, 'project_id'), visibility,
      });
      await tx`insert into tasks(resource_id, task_status, priority, responsible_id, start_date, due_date, recurrence, milestone_id, deliverable_id, parent_task_id, origin_id, origin_message_id, sort_order)
               values (${id}, ${status}, ${optStr(fd, 'priority') ?? 'normal'}, ${responsible}, ${dateOrNull(optStr(fd, 'start_date'))}, ${dateOrNull(optStr(fd, 'due_date'))},
                       ${recurrence}, ${optStr(fd, 'milestone_id')}, ${optStr(fd, 'deliverable_id')}, ${parent}, ${optStr(fd, 'origin_id')}, ${optStr(fd, 'origin_message_id')}, ${Date.now() / 1000})`;
      for (const a of new Set([...assignees, responsible])) await tx`insert into task_assignees(task_id, user_id) values (${id}, ${a}) on conflict do nothing`;
      await audit(tx, 'task.created', { resourceId: id, groupId, new: { title: str(fd, 'title'), status, responsible, assignees, due: optStr(fd, 'due_date') } });
      await activity(tx, 'created', id, groupId, `created the task “${str(fd, 'title')}”`);
      await notify(tx, [...new Set([...assignees, responsible])].filter((a) => a !== u.id), { type: 'task_assigned', title: `${u.name} assigned you “${str(fd, 'title')}”`, resourceId: id, link: `/tasks/${id}` });
      const origin = optStr(fd, 'origin_id');
      if (origin) await tx`insert into resource_links(from_id, to_id, relation, created_by) values (${origin}, ${id}, 'created task', ${u.id}) on conflict do nothing`;
      await broadcast(tx, { t: 'task', r: id });
      return id;
    });
    revalidatePath('/tasks');
    return { id };
  }, 'Task created');
}

async function loadTask(tx: Tx, id: string) {
  const [t] = await tx<{ taskStatus: string; recurrence: string | null; dueDate: string | null; startDate: string | null; responsibleId: string | null; checklist: { text: string; done: boolean }[] }[]>`
    select task_status, recurrence, due_date::text, start_date::text, responsible_id, checklist from tasks where resource_id = ${id}`;
  if (!t) throw new UserError('Task not found.');
  return t;
}

export async function setTaskStatus(id: string, status: string) {
  return run(async () => {
    const u = await requireUser();
    await validStatus(status);
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'task');
      const t = await loadTask(tx, id);
      if (t.taskStatus === status) return;
      if (status === 'completed') {
        const open = await tx<{ title: string }[]>`select r.title from task_dependencies d join tasks t on t.resource_id = d.depends_on_id join resources r on r.id = d.depends_on_id
                                                    where d.task_id = ${id} and t.task_status <> 'completed' and r.deleted_at is null`;
        if (open.length) throw new UserError(`This task depends on unfinished work: ${open.map((o) => `“${o.title}”`).join(', ')}.`);
      }
      await tx`update tasks set task_status = ${status}, completed_at = ${status === 'completed' ? new Date() : null}, completed_by = ${status === 'completed' ? u.id : null} where resource_id = ${id}`;
      await tx`update resources set updated_by = ${u.id} where id = ${id}`;
      await audit(tx, 'task.status_changed', { resourceId: id, old: { status: t.taskStatus }, new: { status } });
      await activity(tx, status === 'completed' ? 'completed' : 'status', id, r.ownerGroupId, status === 'completed' ? `completed “${r.title}”` : `moved “${r.title}” to ${status.replace(/_/g, ' ')}`);
      if (status === 'completed' && t.recurrence && t.dueDate) await nextOccurrence(tx, u, id, t);
      if (status === 'completed') {
        // Let people waiting on this task know it is done.
        const waiting = await tx<{ userId: string }[]>`select distinct coalesce(t.responsible_id, r.created_by) as user_id from task_dependencies d join tasks t on t.resource_id = d.task_id join resources r on r.id = d.task_id where d.depends_on_id = ${id}`;
        await notify(tx, waiting.map((w) => w.userId).filter((x) => x !== u.id), { type: 'task_assigned', title: `“${r.title}” is complete — work that depends on it can continue`, resourceId: id, link: `/tasks/${id}` });
      }
      await broadcast(tx, { t: 'task', r: id });
    });
    revalidatePath('/tasks');
  });
}

async function nextOccurrence(tx: Tx, u: CurrentUser, id: string, t: Awaited<ReturnType<typeof loadTask>>) {
  const step = (d: string) => { const x = new Date(`${d}T00:00:00Z`); const n = t.recurrence === 'weekly' ? addWeeks(x, 1) : t.recurrence === 'biweekly' ? addWeeks(x, 2) : t.recurrence === 'monthly' ? addMonths(x, 1) : addMonths(x, 3); return format(n, 'yyyy-MM-dd'); };
  const [r] = await tx<{ title: string; description: string | null; ownerGroupId: string | null; projectId: string | null; visibility: Visibility }[]>`select title, description, owner_group_id, project_id, visibility::text from resources where id = ${id}`;
  const nid = await createResource(tx, u.id, { kind: 'task', title: r.title, description: r.description, ownerGroupId: r.ownerGroupId, projectId: r.projectId, visibility: r.visibility });
  await tx`insert into tasks(resource_id, task_status, priority, responsible_id, start_date, due_date, recurrence, milestone_id, deliverable_id, checklist, sort_order)
           select ${nid}, 'planned', priority, responsible_id, ${t.startDate ? step(t.startDate) : null}, ${step(t.dueDate!)}, recurrence, milestone_id, deliverable_id,
                  (select coalesce(jsonb_agg(jsonb_set(e, '{done}', 'false')), '[]') from jsonb_array_elements(checklist) e), ${Date.now() / 1000}
             from tasks where resource_id = ${id}`;
  await tx`insert into task_assignees(task_id, user_id) select ${nid}, user_id from task_assignees where task_id = ${id}`;
  await tx`update tasks set recurrence = null where resource_id = ${id}`; // only the newest occurrence carries the rule
  await audit(tx, 'task.recurred', { resourceId: nid, new: { from: id, due: step(t.dueDate!) } });
}

/** Kanban move: new status and position. */
export async function moveTask(id: string, status: string, sortOrder: number) {
  const r = await setTaskStatus(id, status);
  if (!r.ok) return r;
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => { await requireLevel(tx, id, 3, 'task'); await tx`update tasks set sort_order = ${sortOrder} where resource_id = ${id}`; });
  });
}

export async function updateTask(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'task');
      const t = await loadTask(tx, id);
      const before = await tx<{ userId: string }[]>`select user_id from task_assignees where task_id = ${id}`;
      const assignees = fd.has('assignees_present') ? [...new Set(list(fd, 'assignees'))] : before.map((b) => b.userId);
      const responsible = fd.has('responsible_present') ? optStr(fd, 'responsible_id') : t.responsibleId;
      const added = assignees.filter((a) => !before.some((b) => b.userId === a));
      checkAssign(u, r.ownerGroupId, [...added, ...(responsible && responsible !== t.responsibleId ? [responsible] : [])]);
      const recurrence = fd.has('recurrence') ? optStr(fd, 'recurrence') : t.recurrence;
      if (recurrence && !RECUR.includes(recurrence as never)) throw new UserError('Unknown recurrence.');
      const next = {
        priority: optStr(fd, 'priority'), start: fd.has('start_date') ? dateOrNull(optStr(fd, 'start_date')) : t.startDate,
        due: fd.has('due_date') ? dateOrNull(optStr(fd, 'due_date')) : t.dueDate, responsible, recurrence,
        milestone: fd.has('milestone_id') ? optStr(fd, 'milestone_id') : undefined, deliverable: fd.has('deliverable_id') ? optStr(fd, 'deliverable_id') : undefined,
      };
      if (next.start && next.due && next.start > next.due) throw new UserError('The start date must be before the due date.');
      await tx`update tasks set priority = coalesce(${next.priority}, priority), start_date = ${next.start}, due_date = ${next.due}, responsible_id = ${next.responsible},
                 recurrence = ${next.recurrence}, reminder_sent_at = case when due_date is distinct from ${next.due}::date then null else reminder_sent_at end,
                 milestone_id = case when ${next.milestone !== undefined} then ${next.milestone ?? null}::uuid else milestone_id end,
                 deliverable_id = case when ${next.deliverable !== undefined} then ${next.deliverable ?? null}::uuid else deliverable_id end
               where resource_id = ${id}`;
      if (fd.has('title') || fd.has('description'))
        await tx`update resources set title = coalesce(${optStr(fd, 'title')}, title), description = case when ${fd.has('description')} then ${optStr(fd, 'description')} else description end, updated_by = ${u.id} where id = ${id}`;
      await tx`delete from task_assignees where task_id = ${id} and not (user_id = any(${assignees}::uuid[]))`;
      for (const a of assignees) await tx`insert into task_assignees(task_id, user_id) values (${id}, ${a}) on conflict do nothing`;
      await audit(tx, 'task.updated', { resourceId: id, old: { ...t, assignees: before.map((b) => b.userId) }, new: { ...next, assignees } });
      await notify(tx, added.filter((a) => a !== u.id), { type: 'task_assigned', title: `${u.name} assigned you “${r.title}”`, resourceId: id, link: `/tasks/${id}` });
      await broadcast(tx, { t: 'task', r: id });
    });
    revalidatePath(`/tasks/${id}`);
  }, 'Task updated');
}

export async function updateChecklist(id: string, items: { text: string; done: boolean }[]) {
  return run(async () => {
    const u = await requireUser();
    const clean = items.filter((i) => i.text.trim()).slice(0, 100).map((i) => ({ text: i.text.trim().slice(0, 300), done: !!i.done }));
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 3, 'task');
      await tx`update tasks set checklist = ${tx.json(clean as never)} where resource_id = ${id}`;
      await tx`update resources set updated_by = ${u.id} where id = ${id}`;
      await broadcast(tx, { t: 'task', r: id });
    });
  });
}

export async function addDependency(id: string, dependsOn: string) {
  return run(async () => {
    const u = await requireUser();
    if (id === dependsOn) throw new UserError('A task cannot depend on itself.');
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 3, 'task');
      await requireLevel(tx, dependsOn, 1, 'task');
      const [cycle] = await tx<{ v: boolean }[]>`
        with recursive chain(id) as (select depends_on_id from task_dependencies where task_id = ${dependsOn}
          union select d.depends_on_id from task_dependencies d join chain c on d.task_id = c.id)
        select exists (select 1 from chain where id = ${id}) as v`;
      if (cycle?.v) throw new UserError('That would create a circular dependency.');
      await tx`insert into task_dependencies(task_id, depends_on_id) values (${id}, ${dependsOn}) on conflict do nothing`;
      await audit(tx, 'task.dependency_added', { resourceId: id, new: { dependsOn } });
    });
    revalidatePath(`/tasks/${id}`);
  }, 'Dependency added');
}

export async function removeDependency(id: string, dependsOn: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 3, 'task');
      await tx`delete from task_dependencies where task_id = ${id} and depends_on_id = ${dependsOn}`;
      await audit(tx, 'task.dependency_removed', { resourceId: id, old: { dependsOn } });
    });
    revalidatePath(`/tasks/${id}`);
  });
}

export async function quickDue(id: string, days: number) {
  const fd = new FormData(); fd.set('due_date', format(addDays(new Date(), days), 'yyyy-MM-dd'));
  return updateTask(id, fd);
}
