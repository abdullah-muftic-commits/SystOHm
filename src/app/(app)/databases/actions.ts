'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireMember, can } from '@/lib/auth';
import { asUser, type Tx } from '@/lib/db';
import { asActor } from '@/lib/privileged';
import { run, str, optStr, UserError } from '@/lib/action';
import { createResource, requireLevel } from '@/lib/resources';
import { audit, activity } from '@/lib/events';
import { canCustomise } from '@/lib/pages';
import { DATABASE_TEMPLATES, TITLE_FIELD, cleanField, cleanView, cleanValue, convertValue, ValueError, type Field, type View } from '@/lib/database-model';

const UUID = /^[0-9a-f-]{36}$/;
const wrap = async <T,>(fn: () => Promise<T>) => { try { return await fn(); } catch (e) { if (e instanceof ValueError) throw new UserError(e.message); throw e; } };

export async function createDatabase(fd: FormData) {
  const res = await run(async () => {
    const u = await requireMember();
    const title = str(fd, 'title').slice(0, 300);
    if (!title) throw new UserError('Give the database a title.');
    const scope = str(fd, 'scope');
    const groupId = optStr(fd, 'group_id');
    const tplKey = str(fd, 'template') || 'blank';
    const membersEdit = fd.get('members_edit') === 'on';
    const schema = async (tx: Tx): Promise<{ fields: Field[]; views: View[]; icon: string }> => {
      if (tplKey.startsWith('db:')) {
        const [t] = await tx<{ content: { fields?: Field[]; views?: View[] } }[]>`select content from templates where key = ${tplKey.slice(3)} and kind = 'database' and archived_at is null`;
        if (!t?.content?.fields) throw new UserError('This template is no longer available.');
        const fields = t.content.fields.map((f, _i, all) => cleanField(f, all));
        return { fields, views: (t.content.views ?? []).map((v) => cleanView(v, fields)), icon: '🗃️' };
      }
      const t = DATABASE_TEMPLATES[tplKey] ?? DATABASE_TEMPLATES.blank;
      return { ...t.build(), icon: t.icon };
    };
    const make = async (tx: Tx, g: string | null, vis: 'group' | 'action' | 'private') => wrap(async () => {
      const s = await schema(tx);
      const rid = await createResource(tx, u.id, { kind: 'database', title, ownerGroupId: g, visibility: vis, memberLevel: membersEdit ? 'edit' : 'view',
        actionLevel: vis === 'action' && membersEdit ? 'edit' : 'view', category: 'Database', description: optStr(fd, 'description') });
      await tx`insert into databases(resource_id, icon, fields, views) values (${rid}, ${s.icon}, ${tx.json(s.fields as never)}, ${tx.json(s.views as never)})`;
      await audit(tx, 'database.created', { resourceId: rid, groupId: g, new: { title, template: tplKey, fields: s.fields.length } });
      await activity(tx, 'created', rid, g, `created the database “${title}”`);
      return rid;
    });
    if (scope === 'group') {
      if (!groupId || !UUID.test(groupId)) throw new UserError('Choose a group.');
      const member = u.groups.some((g) => g.groupId === groupId && g.role !== 'observer');
      if (!member && !canCustomise(u, groupId)) throw new UserError('You can only add databases to groups you belong to.');
      return member ? asUser(u.id, (tx) => make(tx, groupId, 'group')) : asActor(u.id, (tx) => make(tx, groupId, 'group'));
    }
    if (scope === 'action') {
      if (!can(u, 'platform.configure') && !can(u, 'knowledge.manage')) throw new UserError('Action-wide databases are created by administrators or the knowledge-base maintainers.');
      return asActor(u.id, (tx) => make(tx, null, 'action'));
    }
    return asUser(u.id, (tx) => make(tx, null, 'private'));
  });
  if (res.ok && res.data) { revalidatePath('/databases'); redirect(`/databases/${res.data}`); }
  return res;
}

/**
 * Fields are structure (customisation): they need manage rights. Views (saved filters, sorts, layouts) only need edit rights.
 * Both use the database version so concurrent changes are never silently overwritten.
 */
export async function saveSchema(id: string, input: { fields?: Field[]; views?: View[] }, baseVersion: number) {
  return run(async () => {
    const u = await requireMember();
    return asUser(u.id, (tx) => wrap(async () => {
      const r = await requireLevel(tx, id, input.fields ? 4 : 3, 'database');
      const [cur] = await tx<{ fields: Field[]; views: View[]; version: number }[]>`select fields, views, version from databases where resource_id = ${id} for update`;
      if (cur.version !== baseVersion) throw new UserError('Someone else changed this database a moment ago. Reload to see their changes.');
      let fields = cur.fields;
      if (input.fields) {
        if (!Array.isArray(input.fields) || input.fields.length > 80) throw new UserError('A database can have at most 80 fields.');
        fields = input.fields.map((f) => cleanField(f, input.fields!));
        const title = fields.find((f) => f.id === TITLE_FIELD);
        if (!title || title.type !== 'text') throw new UserError('The first (title) field must stay a text field.');
        fields = [title, ...fields.filter((f) => f.id !== TITLE_FIELD)];
        if (new Set(fields.map((f) => f.id)).size !== fields.length) throw new UserError('Field ids must be unique.');
        for (const f of fields.filter((x) => x.type === 'relation' && x.relationDb && x.relationDb !== id)) await requireLevel(tx, f.relationDb!, 1, 'database');
      }
      // Convert existing values of fields whose type (or relation target) changed, so records stay meaningful.
      const changed = fields.filter((f) => { const o = cur.fields.find((x) => x.id === f.id); return o && (o.type !== f.type || (f.type === 'relation' && (o.relationDb ?? null) !== (f.relationDb ?? null))); });
      if (changed.length) {
        const recs = await tx<{ id: string; values: Record<string, unknown> }[]>`select id, values from db_records where database_id = ${id}`;
        const updates: { id: string; values: Record<string, unknown> }[] = [];
        for (const rec of recs) {
          const values = { ...rec.values }; let touched = false;
          for (const f of changed) {
            if (!(f.id in values)) continue;
            const nv = convertValue(cur.fields.find((x) => x.id === f.id)!, f, values[f.id]);
            if (nv === null) delete values[f.id]; else values[f.id] = nv;
            touched = true;
          }
          if (touched) updates.push({ id: rec.id, values });
        }
        if (updates.length) await tx`update db_records d set values = u.values from jsonb_to_recordset(${tx.json(updates as never)}) as u(id uuid, values jsonb) where d.id = u.id and d.database_id = ${id}`;
      }
      const views = (input.views ?? cur.views).slice(0, 30).map((v) => cleanView(v, fields));
      if (!views.length) throw new UserError('Keep at least one view.');
      const [row] = await tx<{ version: number }[]>`update databases set fields = ${tx.json(fields as never)}, views = ${tx.json(views as never)}, version = version + 1 where resource_id = ${id} returning version`;
      await tx`update resources set updated_by = ${u.id} where id = ${id}`;
      if (input.fields) await audit(tx, 'database.fields_changed', { resourceId: id, groupId: r.ownerGroupId, old: { fields: cur.fields }, new: { fields } });
      if (input.views) await audit(tx, 'database.views_changed', { resourceId: id, groupId: r.ownerGroupId, old: { views: cur.views }, new: { views } });
      return { version: row.version, fields, views };
    }));
  });
}

/** Validates a value, including that every reference points to something that exists and the editor may see. */
async function checkValue(tx: Tx, dbId: string, f: Field, raw: unknown) {
  const v = cleanValue(f, raw);
  if (v === null || !Array.isArray(v)) return v;
  const ids = v as string[];
  if (f.type === 'member') {
    const [ok] = await tx<{ n: number }[]>`select count(*)::int as n from unnest(${ids}::uuid[]) as t(u) where app.can_see_user(u)`;
    if (ok.n !== ids.length) throw new UserError(`“${f.name}” refers to someone you cannot select.`);
  } else if (f.type === 'file') {
    const [ok] = await tx<{ n: number }[]>`select count(*)::int as n from resources where id = any(${ids}::uuid[]) and kind = 'file' and deleted_at is null`;
    if (ok.n !== ids.length) throw new UserError(`“${f.name}” refers to a file you cannot open.`);
  } else if (f.type === 'group') {
    const [ok] = await tx<{ n: number }[]>`select count(*)::int as n from groups where id = any(${ids}::uuid[])`;
    if (ok.n !== ids.length) throw new UserError(`“${f.name}” refers to an unknown group.`);
  } else if (f.type === 'relation') {
    const [ok] = await tx<{ n: number }[]>`select count(*)::int as n from db_records where id = any(${ids}::uuid[]) and database_id = ${f.relationDb ?? dbId}`;
    if (ok.n !== ids.length) throw new UserError(`“${f.name}” refers to a record that does not exist or that you cannot see.`);
  }
  return v;
}

/** Keeps the database findable in universal search by its records' text (searched under the database's own permissions). */
async function reindex(tx: Tx, dbId: string) {
  await tx`update resources set search_text = left((
             select string_agg(v.value, ' ') from (select values from db_records where database_id = ${dbId} order by position limit 2000) d,
                    jsonb_each_text(d.values) v where jsonb_typeof(d.values -> v.key) = 'string'), 200000), updated_at = now()
           where id = ${dbId}`;
}

async function fieldsOf(tx: Tx, dbId: string) {
  const [db] = await tx<{ fields: Field[] }[]>`select fields from databases where resource_id = ${dbId}`;
  if (!db) throw new UserError('Database not found.');
  return db.fields;
}

export async function createRecord(dbId: string, values: Record<string, unknown> = {}, after?: string | null) {
  return run(async () => {
    const u = await requireMember();
    return asUser(u.id, (tx) => wrap(async () => {
      const r = await requireLevel(tx, dbId, 3, 'database');
      const fields = await fieldsOf(tx, dbId);
      const clean: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(values)) {
        const f = fields.find((x) => x.id === k);
        if (!f || f.type === 'formula') continue;
        const c = await checkValue(tx, dbId, f, v);
        if (c !== null) clean[k] = c;
      }
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from db_records where database_id = ${dbId}`;
      if (n >= 20_000) throw new UserError('This database has reached the limit of 20,000 records.');
      let pos: number;
      if (after) {
        const [a] = await tx<{ position: number; next: number | null }[]>`
          select position, (select min(position) from db_records where database_id = ${dbId} and position > x.position) as next from db_records x where id = ${after} and database_id = ${dbId}`;
        pos = a ? (a.next !== null ? (a.position + a.next) / 2 : a.position + 1) : 0;
      } else {
        const [m] = await tx<{ max: number | null }[]>`select max(position) as max from db_records where database_id = ${dbId}`;
        pos = (m?.max ?? 0) + 1;
      }
      const [row] = await tx<{ id: string }[]>`insert into db_records(database_id, values, position) values (${dbId}, ${tx.json(clean as never)}, ${pos}) returning id`;
      await audit(tx, 'database.record_created', { resourceId: dbId, groupId: r.ownerGroupId, new: { record: row.id, values: clean } });
      await tx`update resources set updated_at = now(), updated_by = ${u.id} where id = ${dbId}`;
      await reindex(tx, dbId);
      return { id: row.id, position: pos, values: clean };
    }));
  });
}

export async function updateRecordValue(recordId: string, fieldId: string, value: unknown) {
  return run(async () => {
    const u = await requireMember();
    if (!UUID.test(recordId)) throw new UserError('Unknown record.');
    return asUser(u.id, (tx) => wrap(async () => {
      const [rec] = await tx<{ databaseId: string; values: Record<string, unknown> }[]>`select database_id, values from db_records where id = ${recordId}`;
      if (!rec) throw new UserError('This record no longer exists.');
      const r = await requireLevel(tx, rec.databaseId, 3, 'database');
      const f = (await fieldsOf(tx, rec.databaseId)).find((x) => x.id === fieldId);
      if (!f || f.type === 'formula') throw new UserError('This field cannot be edited.');
      const v = await checkValue(tx, rec.databaseId, f, value);
      const values = { ...rec.values };
      if (v === null) delete values[fieldId]; else values[fieldId] = v;
      await tx`update db_records set values = ${tx.json(values as never)} where id = ${recordId}`;
      await audit(tx, 'database.record_updated', { resourceId: rec.databaseId, groupId: r.ownerGroupId, old: { record: recordId, field: f.name, value: rec.values[fieldId] ?? null }, new: { value: v } });
      await tx`update resources set updated_at = now(), updated_by = ${u.id} where id = ${rec.databaseId}`;
      if (f.type === 'text' || f.type === 'rich_text' || f.type === 'url') await reindex(tx, rec.databaseId);
      return { value: v };
    }));
  });
}

export async function moveRecord(recordId: string, beforeId: string | null, afterId: string | null) {
  return run(async () => {
    const u = await requireMember();
    await asUser(u.id, async (tx) => {
      const [rec] = await tx<{ databaseId: string }[]>`select database_id from db_records where id = ${recordId}`;
      if (!rec) throw new UserError('This record no longer exists.');
      await requireLevel(tx, rec.databaseId, 3, 'database');
      const pos = async (id: string | null) => (id ? (await tx<{ position: number }[]>`select position from db_records where id = ${id} and database_id = ${rec.databaseId}`)[0]?.position ?? null : null);
      const a = await pos(afterId), b = await pos(beforeId);
      const p = a !== null && b !== null ? (a + b) / 2 : a !== null ? a + 1 : b !== null ? b - 1 : 0;
      await tx`update db_records set position = ${p} where id = ${recordId}`;
    });
  });
}

export async function deleteRecords(dbId: string, ids: string[]) {
  return run(async () => {
    const u = await requireMember();
    const list = ids.filter((x) => UUID.test(x)).slice(0, 500);
    if (!list.length) return;
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, dbId, 3, 'database');
      const gone = await tx<{ id: string; values: unknown }[]>`delete from db_records where database_id = ${dbId} and id = any(${list}::uuid[]) returning id, values`;
      // The deleted values are kept in the audit trail, so an administrator can recover them if needed.
      await audit(tx, 'database.records_deleted', { resourceId: dbId, groupId: r.ownerGroupId, old: { records: gone } });
      await tx`update resources set updated_at = now(), updated_by = ${u.id} where id = ${dbId}`;
      await reindex(tx, dbId);
    });
  }, ids.length === 1 ? 'Record deleted' : 'Records deleted');
}

export async function updateDatabaseInfo(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 4, 'database');
      const title = str(fd, 'title').slice(0, 300);
      if (!title) throw new UserError('Give the database a title.');
      const icon = (str(fd, 'icon') || '').slice(0, 8) || null;
      const memberLevel = fd.get('members_edit') === 'on' ? 'edit' : 'view';
      const field = r.visibility === 'action' ? 'action_level' : 'member_level';
      await tx`update resources set title = ${title}, description = ${optStr(fd, 'description')}, ${tx(field)} = ${memberLevel} where id = ${id}`;
      await tx`update databases set icon = ${icon} where resource_id = ${id}`;
      await audit(tx, 'database.updated', { resourceId: id, groupId: r.ownerGroupId, old: { title: r.title, description: r.description, level: r.visibility === 'action' ? r.actionLevel : r.memberLevel }, new: { title, description: optStr(fd, 'description'), level: memberLevel }, security: memberLevel !== (r.visibility === 'action' ? r.actionLevel : r.memberLevel) });
    });
    revalidatePath(`/databases/${id}`);
  }, 'Saved');
}

/**
 * Restores fields or views from an earlier configuration change recorded in the audit trail.
 * `side` chooses the value before ('old') or after ('new') that change. Restoring is itself audited.
 */
export async function restoreSchema(id: string, auditId: number, side: 'old' | 'new') {
  return run(async () => {
    const u = await requireMember();
    return asUser(u.id, (tx) => wrap(async () => {
      const r = await requireLevel(tx, id, 3, 'database');
      // audit_log is readable under RLS by people who manage the resource (non-security entries only).
      const [e] = await tx<{ eventType: string; oldValue: { fields?: Field[]; views?: View[] } | null; newValue: { fields?: Field[]; views?: View[] } | null }[]>`
        select event_type, old_value, new_value from audit_log where id = ${auditId} and resource_id = ${id} and event_type in ('database.fields_changed', 'database.views_changed')`;
      if (!e) throw new UserError('That change is not available to you.');
      const val = side === 'old' ? e.oldValue : e.newValue;
      const isFields = e.eventType === 'database.fields_changed';
      if (isFields && r.level < 4) throw new UserError('Only people who manage this database can change its fields.');
      const [cur] = await tx<{ fields: Field[]; views: View[]; version: number }[]>`select fields, views, version from databases where resource_id = ${id} for update`;
      const fields = isFields ? (val?.fields ?? []).map((f) => cleanField(f, val!.fields!)) : cur.fields;
      if (!fields.some((f) => f.id === TITLE_FIELD)) throw new UserError('That version has no title field and cannot be restored.');
      const views = (isFields ? cur.views : val?.views ?? []).map((v) => cleanView(v, fields));
      if (!views.length) throw new UserError('That version has no views.');
      await tx`update databases set fields = ${tx.json(fields as never)}, views = ${tx.json(views as never)}, version = version + 1 where resource_id = ${id}`;
      await audit(tx, isFields ? 'database.fields_changed' : 'database.views_changed', { resourceId: id, groupId: r.ownerGroupId, old: isFields ? { fields: cur.fields } : { views: cur.views }, new: isFields ? { fields, restoredFrom: auditId } : { views, restoredFrom: auditId } });
      revalidatePath(`/databases/${id}`);
    }));
  }, 'Restored');
}
