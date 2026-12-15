/**
 * Server-enforced permission tests against the real PostgreSQL policies (row-level security, guard
 * triggers and permission functions). Every test runs in a transaction that is rolled back.
 * Requires a migrated and seeded database (npm run db:migrate && npm run db:seed).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sys } from '@/lib/db';
import { search } from '@/lib/search';
import type { CurrentUser } from '@/lib/auth';
import { as, demo, inRollback, level, resourceId, userId } from './helpers';

let ids: Record<string, string> = {};
let docWG1 = '', docWG2 = '', docWG3action = '', glossary = '', litDb = '';

beforeAll(async () => {
  for (const n of ['wg1.leader', 'wg4.leader', 'hanna.kowal', 'ines.duarte', 'coordinator', 'ana.ribeiro', 'chair', 'admin']) ids[n] = await userId(demo(n));
  docWG1 = await resourceId('Scoping review protocol: systems thinking tools in One Health implementation');
  docWG2 = await resourceId('Collaboration gap analysis framework (draft)');
  docWG3action = await resourceId('External communication and dissemination plan');
  glossary = await resourceId('Glossary of systems thinking terms');
  // A database and a member who may edit its records but not manage its schema.
  const pair = (await sys<{ id: string; uid: string }[]>`select d.resource_id as id, m.user_id as uid from databases d join resources r on r.id = d.resource_id
    join group_memberships m on m.group_id = r.owner_group_id
    where r.deleted_at is null and app.level_for(d.resource_id, m.user_id) between 2 and 3 limit 1`)[0];
  litDb = pair?.id ?? ''; ids.dbEditor = pair?.uid ?? '';
});
afterAll(async () => { await sys.end({ timeout: 5 }); });

describe('acceptance 1 — one member, two groups, different roles', () => {
  it('records a separate role per group and applies each one', async () => {
    const roles = await sys<{ code: string; role: string }[]>`
      select g.code, m.role::text from group_memberships m join groups g on g.id = m.group_id where m.user_id = ${ids['ines.duarte']} order by g.code`;
    expect(roles).toEqual([{ code: 'WG1', role: 'member' }, { code: 'WG2', role: 'co_leader' }]);
    await inRollback(async (tx) => {
      expect(await level(tx, docWG2, ids['ines.duarte'])).toBe(4); // co-leads WG2: manage
      expect(await level(tx, docWG1, ids['ines.duarte'])).toBeGreaterThanOrEqual(1);
      expect(await level(tx, docWG1, ids['ines.duarte'])).toBeLessThan(4); // ordinary member of WG1
    });
  });
});

describe('acceptance 2 — a WG leader manages only their own group', () => {
  it('has manage on their group and nothing on another group’s internal document', async () => {
    await inRollback(async (tx) => {
      expect(await level(tx, docWG1, ids['wg1.leader'])).toBe(4);
      expect(await level(tx, docWG2, ids['wg1.leader'])).toBe(0);
    });
  });
  it('cannot change access settings of another group’s item, even by a direct update', async () => {
    await inRollback(async (tx) => {
      const n = await as(tx, ids['wg1.leader'], async () => (await tx`update resources set visibility = 'action' where id = ${docWG2}`).count);
      expect(n).toBe(0); // the row is invisible to them, so nothing is updated
    });
  });
});

describe('acceptance 3 — Action-wide Coordinator sees exactly the authorised groups', () => {
  it('reads an authorised group, loses it when the authorisation is removed, and cannot delete research records', async () => {
    await inRollback(async (tx) => {
      expect(await level(tx, docWG1, ids.coordinator)).toBeGreaterThanOrEqual(1);
      await tx`delete from coordinator_access where user_id = ${ids.coordinator} and group_id = (select id from groups where code = 'WG1')`;
      expect(await level(tx, docWG1, ids.coordinator)).toBe(0);
      expect(await level(tx, docWG3action, ids.coordinator)).toBeLessThan(4); // full access is not manage: no deletion
    });
  });
});

describe('acceptance 8 — private content is not reachable by URL, search or API', () => {
  it('hides the row under row-level security', async () => {
    await inRollback(async (tx) => {
      const rows = await as(tx, ids['wg4.leader'], () => tx`select id, title from resources where id = ${docWG1}`);
      expect(rows).toHaveLength(0);
      const content = await as(tx, ids['wg4.leader'], () => tx`select 1 from documents where resource_id = ${docWG1}`);
      expect(content).toHaveLength(0);
    });
  });
  it('never returns the title or a snippet in search', async () => {
    const outsider = { id: ids['wg4.leader'], isGuest: false } as CurrentUser;
    const insider = { id: ids['wg1.leader'], isGuest: false } as CurrentUser;
    expect((await search(insider, 'Scoping review protocol')).some((r) => r.id === docWG1)).toBe(true);
    const res = await search(outsider, 'Scoping review protocol');
    expect(res.some((r) => r.id === docWG1 || /Scoping review protocol/.test(r.title))).toBe(false);
  });
});

describe('acceptance 9 — one shared resource, several groups', () => {
  it('is linked to more than one group and readable by members of a sharing group', async () => {
    const [{ n }] = await sys<{ n: number }[]>`select count(*)::int as n from resource_groups where resource_id = ${glossary}`;
    expect(n).toBeGreaterThanOrEqual(2);
    await inRollback(async (tx) => { expect(await level(tx, glossary, ids['ana.ribeiro'])).toBeGreaterThanOrEqual(1); });
  });
});

describe('acceptance 11 — deactivation takes effect immediately', () => {
  it('drops every access level to zero in the same instant', async () => {
    await inRollback(async (tx) => {
      expect(await level(tx, docWG1, ids['hanna.kowal'])).toBeGreaterThanOrEqual(1);
      await tx`update users set status = 'deactivated', deactivated_at = now() where id = ${ids['hanna.kowal']}`;
      expect(await level(tx, docWG1, ids['hanna.kowal'])).toBe(0);
      const rows = await as(tx, ids['hanna.kowal'], () => tx`select 1 from resources where id = ${docWG1}`);
      expect(rows).toHaveLength(0);
    });
  });
});

describe('acceptance 16 — permission changes apply to the very next request', () => {
  it('removing a membership removes access without any cache', async () => {
    await inRollback(async (tx) => {
      await tx`delete from group_memberships where user_id = ${ids['hanna.kowal']} and group_id = (select id from groups where code = 'WG1')`;
      expect(await level(tx, docWG1, ids['hanna.kowal'])).toBe(0);
    });
  });
});

describe('guard rails', () => {
  it('audit log is append-only, even for the database owner', async () => {
    await expect(inRollback(async (tx) => { await tx`update audit_log set event_type = 'x' where id = (select max(id) from audit_log)`; })).rejects.toThrow(/append-only/);
    await expect(inRollback(async (tx) => { await tx`delete from audit_log where id = (select max(id) from audit_log)`; })).rejects.toThrow(/append-only/);
  });
  it('the application role cannot write to the audit log directly', async () => {
    await expect(inRollback(async (tx) => {
      await as(tx, ids['wg1.leader'], () => tx`insert into audit_log(event_type, actor_name) values ('forged', 'x')`);
    })).rejects.toThrow();
  });
  it('a member without manage rights cannot change who can see an item', async () => {
    await expect(inRollback(async (tx) => {
      await as(tx, ids['hanna.kowal'], () => tx`update resources set visibility = 'action' where id = ${docWG1}`);
    })).rejects.toThrow(/manage permission|permission/i);
  });
  it('a member cannot change a database’s fields (schema guard)', async () => {
    expect(litDb, 'the demo seed includes a group database that ordinary members can edit').not.toBe('');
    await expect(inRollback(async (tx) => {
      await as(tx, ids.dbEditor, () => tx`update databases set fields = '[]'::jsonb where resource_id = ${litDb}`);
    })).rejects.toThrow(/manage rights/);
  });
  it('the technical administrator has no implicit access to group-internal research content', async () => {
    await inRollback(async (tx) => { expect(await level(tx, docWG1, ids.admin)).toBe(0); });
  });
  it('deposits are visible only to holders of “Deposit approved outputs”', async () => {
    await inRollback(async (tx) => {
      const rows = await as(tx, ids['hanna.kowal'], () => tx`select id from deposits`);
      expect(rows).toHaveLength(0);
      await expect(as(tx, ids['hanna.kowal'], () => tx`insert into deposits(resource_id, metadata, created_by) values (${docWG3action}, '{}'::jsonb, ${ids['hanna.kowal']})`)).rejects.toThrow();
    });
  });
  it('the role table cannot be changed through the application role (Chair cannot grant permissions)', async () => {
    await expect(inRollback(async (tx) => {
      await as(tx, ids.chair, () => tx`update roles set permissions = array_append(permissions, 'content.confidential_access') where key = 'chair'`);
    })).rejects.toThrow();
  });
});
