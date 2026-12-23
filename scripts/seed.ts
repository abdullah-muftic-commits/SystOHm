/*
 * Demonstration environment. Every person, institution and record below is FICTIONAL.
 * Deliverables and milestones are clearly marked as examples and are NOT official SystOHm deliverables.
 */
import postgres from 'postgres';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hash } from '@node-rs/argon2';
import { loadEnv } from './env';

loadEnv();
const sql = postgres(process.argv[2] || process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
const STORAGE = resolve(process.env.STORAGE_LOCAL_DIR || './storage');
const DEMO_PASSWORD = 'systohm-demo-2026';

type Tx = postgres.TransactionSql;
const now = Date.now();
const day = 86400_000;
const at = (d: number, h = 10) => new Date(Math.floor((now + d * day) / day) * day + h * 3600_000);
const dateOnly = (d: number) => new Date(now + d * day).toISOString().slice(0, 10);

// ---------- tiny Tiptap JSON builders ----------
const t = (text: string, marks?: string[]) => ({ type: 'text', text, ...(marks ? { marks: marks.map((m) => ({ type: m })) } : {}) });
const p = (...c: (string | object)[]) => ({ type: 'paragraph', content: c.map((x) => (typeof x === 'string' ? t(x) : x)) });
const h = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const ul = (...items: string[]) => ({ type: 'bulletList', content: items.map((i) => ({ type: 'listItem', content: [p(i)] })) });
const tasks = (...items: [string, boolean][]) => ({ type: 'taskList', content: items.map(([i, c]) => ({ type: 'taskItem', attrs: { checked: c }, content: [p(i)] })) });
const doc = (...c: object[]) => ({ type: 'doc', content: c });
function textOf(n: any): string {
  if (!n) return '';
  if (n.type === 'text') return n.text;
  return (n.content || []).map(textOf).join(n.type === 'doc' ? '\n' : ' ');
}

async function as<T>(userId: string | null, fn: (tx: Tx) => Promise<T>) {
  return sql.begin(async (tx) => {
    if (userId) await tx`select set_config('app.user_id', ${userId}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

async function main() {
  const [{ n }] = await sql`select count(*)::int as n from users`;
  if (n > 0) { console.log('Database already has users — skipping seed. Run `npm run db:reset` first for a fresh demo.'); return; }
  const pw = await hash(DEMO_PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1 });

  const groups = Object.fromEntries((await sql`select id, slug from groups`).map((g) => [g.slug, g.id as string]));
  const roles = Object.fromEntries((await sql`select id, key from roles`).map((r) => [r.key, r.id as string]));

  // ---------- institutions (fictional) ----------
  const inst: Record<string, string> = {};
  for (const [name, country] of [
    ['Northfield Institute of One Health', 'Netherlands'], ['University of Valdoria', 'Portugal'], ['Kestrel Veterinary Research Centre', 'Austria'],
    ['Lakeside School of Public Health', 'Ireland'], ['Adriatic Environmental Sciences Institute', 'Croatia'], ['Danubia University', 'Serbia'],
    ['Balkan Centre for Systems Research', 'Bosnia and Herzegovina'], ['Aurora Polytechnic', 'Finland'], ['Meridian Health Policy Lab', 'Belgium'],
    ['Anatolian Institute of Zoonoses', 'Türkiye'], ['Harbourview Independent Consultancy', 'France'],
  ]) {
    const [r] = await sql`insert into institutions(name, country) values (${name}, ${country}) returning id`;
    inst[name] = r.id;
  }

  // ---------- people (fictional) ----------
  type P = { key: string; email: string; name: string; title?: string; inst: string; country: string; discipline: string; expertise: string[];
             interests: string[]; skills?: string[]; languages?: string[]; tz: string; guest?: boolean; collab?: boolean; resp?: string; orcid?: string };
  const people: P[] = [
    { key: 'admin', email: 'admin@demo.systohm.example', name: 'Alex Morgan', inst: 'Northfield Institute of One Health', country: 'Netherlands', discipline: 'Research software engineering', expertise: ['Data management'], interests: ['Research infrastructure'], tz: 'Europe/Amsterdam', resp: 'Platform administrator (technical)' },
    { key: 'chair', email: 'chair@demo.systohm.example', name: 'Mira Halden', title: 'Prof.', inst: 'Meridian Health Policy Lab', country: 'Belgium', discipline: 'Public health', expertise: ['Public health', 'Policy analysis', 'Systems thinking'], interests: ['One Health governance', 'Implementation science'], tz: 'Europe/Brussels', collab: true, resp: 'Action Chair', orcid: '0000-0002-1825-0097' },
    { key: 'vice', email: 'vicechair@demo.systohm.example', name: 'Tomas Rehn', title: 'Dr.', inst: 'Kestrel Veterinary Research Centre', country: 'Austria', discipline: 'Veterinary medicine', expertise: ['Veterinary medicine', 'Epidemiology'], interests: ['Zoonoses surveillance'], tz: 'Europe/Vienna', resp: 'Action Vice-Chair' },
    { key: 'coord', email: 'coordinator@demo.systohm.example', name: 'Lina Okafor-Berg', title: 'Dr.', inst: 'Aurora Polytechnic', country: 'Finland', discipline: 'Network science', expertise: ['Network analysis', 'Community engagement', 'Systems thinking'], interests: ['Research network governance', 'Science communication'], skills: ['Facilitation', 'Social network analysis'], languages: ['English', 'Finnish', 'Swedish'], tz: 'Europe/Helsinki', collab: true, resp: 'Action-wide Coordinator (Network Coordination Officer)' },
    { key: 'jonas', email: 'wg1.leader@demo.systohm.example', name: 'Jonas Velde', title: 'Dr.', inst: 'Northfield Institute of One Health', country: 'Netherlands', discipline: 'Epidemiology', expertise: ['Epidemiology', 'Systems dynamics', 'Systems thinking'], interests: ['Antimicrobial resistance', 'Scoping reviews'], skills: ['Vensim', 'R'], languages: ['English', 'Dutch', 'German'], tz: 'Europe/Amsterdam', collab: true, resp: 'WG1 Leader' },
    { key: 'aiko', email: 'wg1.colead@demo.systohm.example', name: 'Aiko Brandt', title: 'Dr.', inst: 'Kestrel Veterinary Research Centre', country: 'Austria', discipline: 'Veterinary medicine', expertise: ['Veterinary medicine', 'Participatory modelling'], interests: ['Livestock health', 'Participatory methods'], tz: 'Europe/Vienna', resp: 'WG1 Co-leader' },
    { key: 'sara', email: 'wg2.leader@demo.systohm.example', name: 'Sara Lind', title: 'Prof.', inst: 'Aurora Polytechnic', country: 'Finland', discipline: 'Environmental sciences', expertise: ['Environmental sciences', 'Qualitative research'], interests: ['Transdisciplinary collaboration', 'Water and health'], tz: 'Europe/Helsinki', collab: true, resp: 'WG2 Leader' },
    { key: 'ines', email: 'ines.duarte@demo.systohm.example', name: 'Inês Duarte', title: 'Dr.', inst: 'University of Valdoria', country: 'Portugal', discipline: 'Public health', expertise: ['Public health', 'Qualitative research', 'Systems thinking', 'Participatory modelling'], interests: ['Stakeholder engagement', 'Collaboration gaps'], skills: ['NVivo', 'Group model building'], languages: ['Portuguese', 'English', 'Spanish'], tz: 'Europe/Lisbon', collab: true, resp: 'WG2 Co-leader; member of WG1' },
    { key: 'nadia', email: 'wg3.leader@demo.systohm.example', name: 'Nadia Rahimi', title: 'Dr.', inst: 'Lakeside School of Public Health', country: 'Ireland', discipline: 'Health communication', expertise: ['Community engagement', 'Policy analysis'], interests: ['Science communication', 'Citizen science'], tz: 'Europe/Dublin', resp: 'WG3 Leader' },
    { key: 'olivier', email: 'wg3.colead@demo.systohm.example', name: 'Olivier Castel', title: 'Dr.', inst: 'Harbourview Independent Consultancy', country: 'France', discipline: 'Communication science', expertise: ['Community engagement'], interests: ['Visual communication'], tz: 'Europe/Paris', resp: 'WG3 Co-leader' },
    { key: 'katarina', email: 'wg4.leader@demo.systohm.example', name: 'Katarina Novak', title: 'Dr.', inst: 'Adriatic Environmental Sciences Institute', country: 'Croatia', discipline: 'Network science', expertise: ['Network analysis', 'Systems thinking'], interests: ['Network sustainability'], tz: 'Europe/Zagreb', resp: 'WG4 Leader' },
    { key: 'felix', email: 'wg4.colead@demo.systohm.example', name: 'Felix Amari', title: 'Dr.', inst: 'Danubia University', country: 'Serbia', discipline: 'Biostatistics', expertise: ['Biostatistics', 'Artificial intelligence'], interests: ['Data infrastructure'], tz: 'Europe/Belgrade', resp: 'WG4 Co-leader' },
    { key: 'ilse', email: 'wg5.leader@demo.systohm.example', name: 'Ilse Varga', title: 'Dr.', inst: 'Kestrel Veterinary Research Centre', country: 'Austria', discipline: 'Research evaluation', expertise: ['Policy analysis', 'Participatory modelling'], interests: ['Research impact'], tz: 'Europe/Vienna', resp: 'WG5 Leader', collab: true },
    { key: 'mateus', email: 'wg5.colead@demo.systohm.example', name: 'Mateus Ferrant', title: 'Dr.', inst: 'University of Valdoria', country: 'Portugal', discipline: 'Science policy', expertise: ['Policy analysis', 'Community engagement'], interests: ['Knowledge transfer'], tz: 'Europe/Lisbon', resp: 'WG5 Co-leader' },
    { key: 'yusuf', email: 'yri.rep@demo.systohm.example', name: 'Yusuf Demir', title: 'Dr.', inst: 'Anatolian Institute of Zoonoses', country: 'Türkiye', discipline: 'Epidemiology', expertise: ['Epidemiology', 'Network analysis'], interests: ['Early-career mentoring', 'Zoonotic spillover'], languages: ['Turkish', 'English'], tz: 'Europe/Istanbul', collab: true, resp: 'Young Researcher and Innovator Representative' },
    { key: 'hanna', email: 'hanna.kowal@demo.systohm.example', name: 'Hanna Kowal', title: 'Dr.', inst: 'Balkan Centre for Systems Research', country: 'Bosnia and Herzegovina', discipline: 'Systems science', expertise: ['Systems dynamics', 'Participatory modelling', 'Systems thinking'], interests: ['Causal loop diagrams', 'Food systems'], skills: ['Stella', 'Kumu'], languages: ['Bosnian', 'English', 'German'], tz: 'Europe/Sarajevo', collab: true },
    { key: 'pieter', email: 'pieter.vandam@demo.systohm.example', name: 'Pieter van Dam', title: 'Dr.', inst: 'Northfield Institute of One Health', country: 'Netherlands', discipline: 'Data science', expertise: ['Artificial intelligence', 'Network analysis'], interests: ['Knowledge graphs'], tz: 'Europe/Amsterdam' },
    { key: 'ana', email: 'ana.ribeiro@demo.systohm.example', name: 'Ana Ribeiro', inst: 'University of Valdoria', country: 'Portugal', discipline: 'Environmental sciences', expertise: ['Environmental sciences', 'Qualitative research'], interests: ['Water quality', 'Interviews'], tz: 'Europe/Lisbon', collab: true },
    { key: 'luka', email: 'luka.horvat@demo.systohm.example', name: 'Luka Horvat', title: 'Dr.', inst: 'Adriatic Environmental Sciences Institute', country: 'Croatia', discipline: 'Ecology', expertise: ['Environmental sciences', 'Community engagement'], interests: ['Coastal ecosystems'], tz: 'Europe/Zagreb' },
    { key: 'eva', email: 'eva.marin@demo.systohm.example', name: 'Eva Marin', title: 'Dr.', inst: 'Danubia University', country: 'Serbia', discipline: 'Sociology', expertise: ['Qualitative research', 'Network analysis'], interests: ['Research collaboration'], tz: 'Europe/Belgrade' },
    { key: 'samuel', email: 'samuel.osei@demo.systohm.example', name: 'Samuel Osei', title: 'Dr.', inst: 'Lakeside School of Public Health', country: 'Ireland', discipline: 'Epidemiology', expertise: ['Epidemiology', 'Biostatistics'], interests: ['Surveillance systems'], tz: 'Europe/Dublin' },
    { key: 'guest', email: 'robin.faye@guest.example', name: 'Robin Faye', title: 'Dr.', inst: 'Harbourview Independent Consultancy', country: 'France', discipline: 'Evaluation', expertise: ['Policy analysis'], interests: ['Programme evaluation'], tz: 'Europe/Paris', guest: true, resp: 'External reviewer (guest)' },
  ];
  const U: Record<string, string> = {};
  for (const x of people) {
    const id = randomUUID();
    U[x.key] = id;
    await sql`insert into users(id, email, password_hash, status, is_guest, guest_expires_at, approved_at, is_demo, last_seen_at, previous_seen_at, catch_up_from)
              values (${id}, ${x.email}, ${pw}, 'active', ${!!x.guest}, ${x.guest ? at(200) : null}, now(), true, ${at(-1)}, ${at(-4)}, ${at(-4)})`;
    await sql`insert into profiles(user_id, full_name, academic_title, institution_id, country, discipline, research_interests, expertise, skills, languages,
                                   responsibilities, orcid, timezone, available_for_collab, bio)
              values (${id}, ${x.name}, ${x.title ?? null}, ${inst[x.inst]}, ${x.country}, ${x.discipline}, ${x.interests}, ${x.expertise},
                      ${x.skills ?? []}, ${x.languages ?? ['English']}, ${x.resp ?? null}, ${x.orcid ?? null}, ${x.tz}, ${!!x.collab},
                      ${'Fictional demonstration profile. ' + (x.resp ?? 'Working Group member.')})`;
    await sql`insert into user_preferences(user_id) values (${id})`;
  }
  console.log('people created');

  // ---------- roles & memberships ----------
  const role = (u: string, r: string) => sql`insert into user_roles(user_id, role_id, granted_by) values (${U[u]}, ${roles[r]}, ${U.admin})`;
  await role('admin', 'super_admin');
  await role('chair', 'chair');
  await role('vice', 'vice_chair');
  await role('coord', 'coordinator');
  await role('yusuf', 'yri_rep');
  for (const k of ['chair', 'vice', 'jonas', 'sara', 'nadia', 'katarina', 'hanna']) await role(k, 'mc_member');
  await sql`insert into user_roles(user_id, role_id, group_id, granted_by) values (${U.pieter}, ${roles.wg_editor}, ${groups.wg4}, ${U.katarina})`;

  const mem = (g: string, u: string, r: string) => sql`insert into group_memberships(group_id, user_id, role, added_by) values (${groups[g]}, ${U[u]}, ${r}, ${U.admin})`;
  await mem('wg1', 'jonas', 'leader'); await mem('wg1', 'aiko', 'co_leader'); await mem('wg1', 'hanna', 'member'); await mem('wg1', 'pieter', 'member'); await mem('wg1', 'ines', 'member');
  await mem('wg2', 'sara', 'leader'); await mem('wg2', 'ines', 'co_leader'); await mem('wg2', 'ana', 'member'); await mem('wg2', 'samuel', 'member');
  await mem('wg3', 'nadia', 'leader'); await mem('wg3', 'olivier', 'co_leader'); await mem('wg3', 'luka', 'member'); await mem('wg3', 'yusuf', 'member');
  await mem('wg4', 'katarina', 'leader'); await mem('wg4', 'felix', 'co_leader'); await mem('wg4', 'eva', 'member'); await mem('wg4', 'pieter', 'member'); await mem('wg4', 'coord', 'member');
  await mem('wg5', 'ilse', 'leader'); await mem('wg5', 'mateus', 'co_leader'); await mem('wg5', 'samuel', 'member'); await mem('wg5', 'luka', 'member');
  await mem('mc', 'chair', 'leader'); await mem('mc', 'vice', 'co_leader');
  for (const k of ['jonas', 'sara', 'nadia', 'katarina', 'ilse', 'hanna']) await mem('mc', k, 'member');
  await mem('yri', 'yusuf', 'leader'); await mem('yri', 'ana', 'member'); await mem('yri', 'luka', 'member');

  // Coordinator access is explicit and configurable per group
  await sql`insert into coordinator_access(user_id, group_id, level, include_internal, granted_by) values
            (${U.coord}, ${groups.wg1}, 'read', true, ${U.chair}),
            (${U.coord}, ${groups.wg2}, 'read', false, ${U.chair}),
            (${U.coord}, ${groups.wg3}, 'full', true, ${U.chair}),
            (${U.coord}, ${groups.wg4}, 'full', true, ${U.chair}),
            (${U.coord}, ${groups.wg5}, 'read', false, ${U.chair})`;

  // ---------- grant periods (placeholders until confirmed) ----------
  const gp: string[] = [];
  for (let i = 0; i < 4; i++) {
    const [r] = await sql`insert into grant_periods(code, name, starts_on, ends_on, notes)
      values (${'GP' + (i + 1)}, ${'Grant Period ' + (i + 1)}, ${`${2026 + i}-10-23`}, ${`${2027 + i}-10-22`},
              'Placeholder dates spanning the Action duration. Replace with the dates of the signed Grant Agreement.') returning id`;
    gp.push(r.id);
  }

  // ---------- helpers ----------
  async function resource(tx: Tx, o: { kind: string; title: string; by: string; group?: string | null; vis?: string; description?: string; parent?: string | null;
    project?: string | null; category?: string; tags?: string[]; status?: string; shared?: string[]; searchText?: string; createdAt?: Date; memberLevel?: string; actionLevel?: string }) {
    const id = randomUUID();
    await tx`insert into resources(id, kind, title, description, owner_group_id, project_id, parent_id, visibility, member_level, action_level, category, tags, status,
                                   created_by, updated_by, search_text, created_at, updated_at)
             values (${id}, ${o.kind}, ${o.title}, ${o.description ?? null}, ${o.group ? groups[o.group] : null}, ${o.project ?? null}, ${o.parent ?? null},
                     ${o.vis ?? 'group'}, ${o.memberLevel ?? 'edit'}, ${o.actionLevel ?? 'view'}, ${o.category ?? null}, ${o.tags ?? []}, ${o.status ?? 'working'},
                     ${U[o.by]}, ${U[o.by]}, ${o.searchText ?? null}, ${o.createdAt ?? new Date()}, ${o.createdAt ?? new Date()})`;
    for (const g of o.shared ?? []) await tx`insert into resource_groups(resource_id, group_id, level, added_by) values (${id}, ${groups[g]}, 'comment', ${U[o.by]})`;
    return id;
  }
  async function auditAs(tx: Tx, by: string, event: string, rid: string | null, nv: object | null = null, ver: string | null = null) {
    await tx`select set_config('app.user_id', ${U[by]}, true)`;
    await tx`select app.audit(${event}, ${rid}, null, null, ${nv ? tx.json(nv as never) : null}, ${ver}, false, null)`;
  }
  async function act(tx: Tx, by: string, verb: string, rid: string | null, group: string | null, summary: string, ago = 0) {
    await tx`insert into activity_events(actor_id, verb, resource_id, group_id, summary, created_at)
             values (${U[by]}, ${verb}, ${rid}, ${group ? groups[group] : null}, ${summary}, ${new Date(now - ago * 3600_000)})`;
  }
  async function document(tx: Tx, o: Parameters<typeof resource>[1] & { versions: { by: string; json: object; name?: string; kind?: string; hoursAgo: number }[] }) {
    const latest = o.versions[o.versions.length - 1];
    const id = await resource(tx, { ...o, searchText: textOf(latest.json), createdAt: new Date(now - o.versions[0].hoursAgo * 3600_000) });
    await tx`insert into documents(resource_id, content_json, word_count, last_edited_by, last_edited_at)
             values (${id}, ${tx.json(latest.json as never)}, ${textOf(latest.json).split(/\s+/).filter(Boolean).length}, ${U[latest.by]}, ${new Date(now - latest.hoursAgo * 3600_000)})`;
    let n = 0;
    for (const v of o.versions) {
      n++;
      const vid = randomUUID();
      await tx`insert into document_versions(id, resource_id, version_number, name, kind, content_json, created_by, created_at)
               values (${vid}, ${id}, ${n}, ${v.name ?? null}, ${v.kind ?? (n === 1 ? 'initial' : 'named')}, ${tx.json(v.json as never)}, ${U[v.by]}, ${new Date(now - v.hoursAgo * 3600_000)})`;
      await tx`insert into document_contributors(resource_id, user_id, first_contributed, last_contributed) values (${id}, ${U[v.by]}, ${new Date(now - v.hoursAgo * 3600_000)}, ${new Date(now - v.hoursAgo * 3600_000)})
               on conflict (resource_id, user_id) do update set last_contributed = excluded.last_contributed, edit_sessions = document_contributors.edit_sessions + 1`;
      await auditAs(tx, v.by, n === 1 ? 'document.created' : 'document.version_saved', id, { version: n, name: v.name ?? null }, vid);
    }
    await tx`update resources set updated_by = ${U[latest.by]}, updated_at = ${new Date(now - latest.hoursAgo * 3600_000)} where id = ${id}`;
    return id;
  }
  async function file(tx: Tx, o: { title: string; by: string; group: string | null; parent?: string | null; category: string; vis?: string; shared?: string[]; tags?: string[];
    versions: { filename: string; mime: string; content: string; by: string; note?: string; hoursAgo: number }[]; description?: string; doi?: string; licence?: string }) {
    const id = await resource(tx, { kind: 'file', title: o.title, by: o.by, group: o.group, parent: o.parent, category: o.category, vis: o.vis, shared: o.shared, tags: o.tags,
                                    description: o.description, searchText: o.versions[o.versions.length - 1].content.slice(0, 20000), createdAt: new Date(now - o.versions[0].hoursAgo * 3600_000) });
    if (o.doi || o.licence) await tx`update resources set doi = ${o.doi ?? null}, licence = ${o.licence ?? null} where id = ${id}`;
    await tx`insert into files(resource_id) values (${id})`;
    let n = 0, last = '';
    for (const v of o.versions) {
      n++;
      const vid = randomUUID();
      const buf = Buffer.from(v.content, 'utf8');
      const key = `files/${id}/${vid}`;
      mkdirSync(dirname(join(STORAGE, key)), { recursive: true });
      writeFileSync(join(STORAGE, key), buf);
      await tx`insert into file_versions(id, resource_id, version_number, storage_key, filename, mime_type, size_bytes, sha256, scan_status, extracted_text, change_note, uploaded_by, uploaded_at)
               values (${vid}, ${id}, ${n}, ${key}, ${v.filename}, ${v.mime}, ${buf.length}, ${createHash('sha256').update(buf).digest('hex')}, 'not_scanned',
                       ${v.content.slice(0, 100000)}, ${v.note ?? null}, ${U[v.by]}, ${new Date(now - v.hoursAgo * 3600_000)})`;
      await auditAs(tx, v.by, n === 1 ? 'file.uploaded' : 'file.replaced', id, { version: n, filename: v.filename, size: buf.length }, vid);
      last = vid;
    }
    await tx`update files set current_version_id = ${last} where resource_id = ${id}`;
    return id;
  }
  async function channel(tx: Tx, o: { title: string; by: string; group?: string | null; vis?: string; type?: string; topic?: string; shared?: string[]; dmKey?: string }) {
    const id = await resource(tx, { kind: 'channel', title: o.title, by: o.by, group: o.group ?? null, vis: o.vis ?? 'group', shared: o.shared, memberLevel: 'edit', actionLevel: 'comment' });
    await tx`insert into channels(resource_id, channel_type, topic, dm_key) values (${id}, ${o.type ?? 'topic'}, ${o.topic ?? null}, ${o.dmKey ?? null})`;
    return id;
  }
  async function msg(tx: Tx, ch: string, by: string, body: string, hoursAgo: number, extra: { thread?: string; question?: boolean; pinned?: boolean } = {}) {
    const id = randomUUID();
    await tx`insert into messages(id, channel_id, thread_root_id, author_id, body, is_question, pinned, created_at)
             values (${id}, ${ch}, ${extra.thread ?? null}, ${U[by]}, ${body}, ${!!extra.question}, ${!!extra.pinned}, ${new Date(now - hoursAgo * 3600_000)})`;
    return id;
  }
  async function task(tx: Tx, o: { title: string; by: string; group: string; responsible: string; assignees?: string[]; status: string; priority?: string; due: number;
    project?: string | null; vis?: string; description?: string; deliverable?: string; milestone?: string; origin?: string; checklist?: { text: string; done: boolean }[] }) {
    const id = await resource(tx, { kind: 'task', title: o.title, by: o.by, group: o.group, project: o.project ?? null, vis: o.vis ?? 'group', description: o.description, searchText: o.description });
    await tx`insert into tasks(resource_id, task_status, priority, responsible_id, due_date, deliverable_id, milestone_id, origin_id, checklist, completed_at, completed_by)
             values (${id}, ${o.status}, ${o.priority ?? 'normal'}, ${U[o.responsible]}, ${dateOnly(o.due)}, ${o.deliverable ?? null}, ${o.milestone ?? null}, ${o.origin ?? null},
                     ${tx.json((o.checklist ?? []) as never)}, ${o.status === 'completed' ? new Date(now - 2 * day) : null}, ${o.status === 'completed' ? U[o.responsible] : null})`;
    for (const a of new Set([o.responsible, ...(o.assignees ?? [])])) await tx`insert into task_assignees(task_id, user_id) values (${id}, ${U[a]})`;
    await auditAs(tx, o.by, 'task.created', id, { title: o.title, responsible: o.responsible });
    if (o.status === 'completed') await auditAs(tx, o.responsible, 'task.completed', id);
    return id;
  }
  async function meeting(tx: Tx, o: { title: string; by: string; group?: string | null; type: string; start: Date; minutes: number; vis?: string; shared?: string[];
    participants: string[]; location?: string; video?: string; description?: string; status?: string }) {
    const id = await resource(tx, { kind: 'meeting', title: o.title, by: o.by, group: o.group ?? null, vis: o.vis ?? 'group', shared: o.shared, description: o.description, searchText: o.description });
    await tx`insert into meetings(resource_id, meeting_type, starts_at, ends_at, location, video_url, meeting_status)
             values (${id}, ${o.type}, ${o.start}, ${new Date(o.start.getTime() + o.minutes * 60000)}, ${o.location ?? null}, ${o.video ?? null}, ${o.status ?? 'scheduled'})`;
    for (const u of new Set([o.by, ...o.participants]))
      await tx`insert into meeting_participants(meeting_id, user_id, rsvp, role) values (${id}, ${U[u]}, ${u === o.by ? 'yes' : 'invited'}, ${u === o.by ? 'organiser' : 'participant'})`;
    return id;
  }

  await as(null, async (tx) => {
    // ---------- example work plan (clearly NOT official) ----------
    const ms1 = await resource(tx, { kind: 'milestone', title: '[Example] Network kick-off completed', by: 'chair', group: 'wg4', vis: 'action', description: 'Example milestone for demonstration only.' });
    await tx`insert into milestones(resource_id, code, due_date, achieved_at, grant_period_id) values (${ms1}, 'EX-M1', ${dateOnly(-30)}, ${at(-28)}, ${gp[0]})`;
    const ms2 = await resource(tx, { kind: 'milestone', title: '[Example] Inventory of systems thinking tools compiled', by: 'chair', group: 'wg1', vis: 'action', description: 'Example milestone for demonstration only.' });
    await tx`insert into milestones(resource_id, code, due_date, grant_period_id) values (${ms2}, 'EX-M2', ${dateOnly(75)}, ${gp[0]})`;

    const del1 = await resource(tx, { kind: 'deliverable', title: '[Example] Report on uses of systems thinking in One Health implementation', by: 'chair', group: 'wg1', vis: 'action', shared: ['wg2'],
      description: 'EXAMPLE deliverable created for the demonstration environment. Official deliverables must be imported from the Memorandum of Understanding by an authorised user.' });
    await tx`insert into deliverables(resource_id, code, responsible_group_id, responsible_user_id, due_date, grant_period_id, progress_method, is_official, official_source)
             values (${del1}, 'EX-D1', ${groups.wg1}, ${U.jonas}, ${dateOnly(160)}, ${gp[0]}, 'tasks', false, 'Demonstration example — not from the MoU')`;
    await tx`insert into deliverable_contributors(deliverable_id, user_id, credit_roles) values (${del1}, ${U.hanna}, '{Investigation,Writing – original draft}'), (${del1}, ${U.ines}, '{Methodology}')`;
    const del2 = await resource(tx, { kind: 'deliverable', title: '[Example] Internal communication plan', by: 'chair', group: 'wg4', vis: 'action',
      description: 'EXAMPLE deliverable for demonstration only.' });
    await tx`insert into deliverables(resource_id, code, responsible_group_id, responsible_user_id, due_date, grant_period_id, progress_method, manual_progress, is_official, official_source)
             values (${del2}, 'EX-D2', ${groups.wg4}, ${U.katarina}, ${dateOnly(40)}, ${gp[0]}, 'manual', 60, false, 'Demonstration example — not from the MoU')`;
    await tx`update milestones set deliverable_id = ${del1} where resource_id = ${ms2}`;

    // ---------- projects ----------
    const proj1 = await resource(tx, { kind: 'project', title: 'Systems thinking tool inventory pilot', by: 'jonas', group: 'wg1', vis: 'group', description: 'Pilot inventory and test of innovative systems thinking tools with partner sites.' });
    await tx`insert into projects(resource_id, starts_on, ends_on, lead_id) values (${proj1}, ${dateOnly(-40)}, ${dateOnly(200)}, ${U.hanna})`;
    await tx`insert into project_members(project_id, user_id, role) values (${proj1}, ${U.hanna}, 'lead'), (${proj1}, ${U.pieter}, 'member'), (${proj1}, ${U.jonas}, 'member')`;
    const proj2 = await resource(tx, { kind: 'project', title: 'Joint methods catalogue (WG1 × WG2)', by: 'ines', group: 'wg2', vis: 'selected_groups', shared: ['wg1'], description: 'Temporary intergroup project space for a shared catalogue of bridging and systems methods.' });
    await tx`insert into projects(resource_id, starts_on, ends_on, lead_id, is_cross_group) values (${proj2}, ${dateOnly(-10)}, ${dateOnly(150)}, ${U.ines}, true)`;
    await tx`insert into project_members(project_id, user_id, role) values (${proj2}, ${U.ines}, 'lead'), (${proj2}, ${U.hanna}, 'member'), (${proj2}, ${U.ana}, 'member')`;
    const proj3 = await resource(tx, { kind: 'project', title: 'Confidential partner interviews', by: 'sara', group: 'wg2', vis: 'project', description: 'Restricted project team: interview transcripts are only visible to the project team.' });
    await tx`insert into projects(resource_id, starts_on, lead_id) values (${proj3}, ${dateOnly(-20)}, ${U.sara})`;
    await tx`insert into project_members(project_id, user_id, role) values (${proj3}, ${U.sara}, 'lead'), (${proj3}, ${U.ana}, 'member')`;

    // ---------- folders & files ----------
    const f1 = await resource(tx, { kind: 'folder', title: 'Literature and search strategy', by: 'jonas', group: 'wg1', category: 'Literature and references' });
    const f2 = await resource(tx, { kind: 'folder', title: 'Survey instruments', by: 'sara', group: 'wg2', category: 'Survey instruments' });
    const f3 = await resource(tx, { kind: 'folder', title: 'Shared with external reviewer', by: 'nadia', group: 'wg3', vis: 'external' });
    const f4 = await resource(tx, { kind: 'folder', title: 'Action-wide resources', by: 'coord', group: null, vis: 'action', category: 'COST administrative resources' });
    await file(tx, { title: 'Search strategy (Scopus, PubMed, Web of Science)', by: 'hanna', group: 'wg1', parent: f1, category: 'Literature and references', tags: ['scoping review', 'search'],
      versions: [
        { filename: 'search-strategy.txt', mime: 'text/plain', content: 'Search strategy v1\n("systems thinking" OR "system dynamics" OR "causal loop") AND ("One Health")\nDatabases: PubMed, Scopus', by: 'hanna', hoursAgo: 240 },
        { filename: 'search-strategy.txt', mime: 'text/plain', content: 'Search strategy v2\n("systems thinking" OR "system dynamics" OR "causal loop" OR "group model building" OR "participatory modelling") AND ("One Health" OR "EcoHealth" OR "Planetary Health")\nDatabases: PubMed, Scopus, Web of Science\nDate limits: 2000–2026', by: 'jonas', note: 'Added Web of Science and broadened terms', hoursAgo: 30 },
      ] });
    await file(tx, { title: 'Reference library (BibTeX)', by: 'hanna', group: 'wg1', parent: f1, category: 'Literature and references', vis: 'selected_groups', shared: ['wg2'],
      versions: [{ filename: 'systohm-references.bib', mime: 'application/x-bibtex', content: '@article{example2024,\n  title={An example article on systems thinking in One Health (fictional)},\n  author={Example, A. and Sample, B.},\n  journal={Journal of Fictional Studies},\n  year={2024}\n}\n', by: 'hanna', hoursAgo: 100 }] });
    await file(tx, { title: 'Collaboration gap survey — draft questionnaire', by: 'ana', group: 'wg2', parent: f2, category: 'Survey instruments', tags: ['survey', 'draft'],
      versions: [{ filename: 'gap-survey-draft.csv', mime: 'text/csv', content: 'id,question,type\nQ1,Which sectors do you regularly collaborate with?,multiple choice\nQ2,What prevents collaboration with other sectors?,open\nQ3,How useful are shared models for joint decisions?,likert\n', by: 'ana', hoursAgo: 50 }] });
    await file(tx, { title: 'Newsletter plan for external review', by: 'olivier', group: 'wg3', parent: f3, category: 'Policy documents', vis: 'external',
      versions: [{ filename: 'newsletter-plan.md', mime: 'text/markdown', content: '# Newsletter plan\n\n- Quarterly issues\n- Audience: practitioners and policymakers\n- Fictional demonstration content', by: 'olivier', hoursAgo: 70 }] });
    await file(tx, { title: 'COST Action guidance — links and notes', by: 'coord', group: null, parent: f4, category: 'COST administrative resources', vis: 'action',
      versions: [{ filename: 'cost-guidance-notes.md', mime: 'text/markdown', content: '# COST guidance notes\n\nThis note lists where official COST documents can be found. Always consult the current official COST documents for rules on eligibility, reimbursement and reporting.\n\n- COST Action CA25122 page: https://www.cost.eu/actions/CA25122/\n', by: 'coord', hoursAgo: 120 }] });
    const interviewFile = await file(tx, { title: 'Interview transcript P07 (restricted)', by: 'ana', group: 'wg2', category: 'Research datasets', vis: 'project',
      versions: [{ filename: 'transcript-p07.txt', mime: 'text/plain', content: 'Fictional interview transcript placeholder. Restricted to the project team.', by: 'ana', hoursAgo: 60 }] });
    await tx`update resources set project_id = ${proj3} where id = ${interviewFile}`;

    // ---------- documents ----------
    const v1 = doc(h(1, 'Scoping review protocol: systems thinking tools in One Health implementation'), p('Draft protocol for WG1.'), h(2, 'Review question'), p('Which systems thinking tools have been used to support One Health implementation, and with what reported experiences?'));
    const v2 = doc(h(1, 'Scoping review protocol: systems thinking tools in One Health implementation'), p('Draft protocol for WG1, following the JBI scoping review methodology.'),
      h(2, 'Review question'), p('Which systems thinking tools have been used to support One Health implementation, and with what reported experiences?'),
      h(2, 'Eligibility criteria'), ul('Population: actors involved in One Health implementation', 'Concept: use of a systems thinking tool or method', 'Context: any setting, 2000–2026'));
    const v3 = doc(h(1, 'Scoping review protocol: systems thinking tools in One Health implementation'), p('Protocol for WG1, following the JBI scoping review methodology. ', t('Fictional demonstration content.', ['italic'])),
      h(2, 'Review question'), p('Which systems thinking tools have been used to support One Health implementation, and with what reported experiences?'),
      h(2, 'Eligibility criteria'), ul('Population: actors involved in One Health implementation', 'Concept: use of a systems thinking tool or method (e.g. causal loop diagrams, system dynamics, group model building)', 'Context: any setting, 2000–2026, any language with an English abstract'),
      h(2, 'Search strategy'), p('See the linked search strategy file in the repository.'),
      h(2, 'Next steps'), tasks(['Pilot screening on 50 records', true], ['Calibrate data extraction form', false], ['Ask WG2 for input on methodology selection', false]));
    const docProtocol = await document(tx, { kind: 'document', title: 'Scoping review protocol: systems thinking tools in One Health implementation', by: 'jonas', group: 'wg1', category: 'Research protocols', tags: ['scoping review', 'protocol'], project: proj1,
      versions: [{ by: 'jonas', json: v1, hoursAgo: 300 }, { by: 'hanna', json: v2, name: 'Eligibility criteria added', hoursAgo: 120 }, { by: 'ines', json: v3, name: 'Version for WG review', hoursAgo: 20 }] });
    await tx`update resources set status = 'under_review' where id = ${docProtocol}`;
    await tx`update documents set review_requested_at = ${at(-0.8)}, review_requested_by = ${U.jonas} where resource_id = ${docProtocol}`;
    await tx`insert into comments(resource_id, anchor_id, anchor_text, body, created_by, created_at) values
      (${docProtocol}, null, null, 'Should we also include "soft systems methodology" explicitly in the concept definition?', ${U.aiko}, ${at(-0.5)})`;

    const docGap = await document(tx, { kind: 'document', title: 'Collaboration gap analysis framework (draft)', by: 'sara', group: 'wg2', category: 'Methodological frameworks', tags: ['framework'],
      versions: [{ by: 'sara', json: doc(h(1, 'Collaboration gap analysis framework'), p('This draft framework describes dimensions of collaboration gaps between human, animal and environmental health sectors.'), h(2, 'Dimensions'), ul('Structural', 'Cognitive', 'Relational', 'Institutional')), hoursAgo: 90 }] });
    const docComm = await document(tx, { kind: 'document', title: 'External communication and dissemination plan', by: 'nadia', group: 'wg3', vis: 'action', category: 'Policy documents', status: 'approved',
      versions: [{ by: 'nadia', json: doc(h(1, 'External communication and dissemination plan'), p('Audiences, channels and timing for communication beyond the Action.'), h(2, 'Audiences'), ul('Researchers', 'Practitioners', 'Policymakers', 'Communities')), hoursAgo: 400 },
                 { by: 'olivier', json: doc(h(1, 'External communication and dissemination plan'), p('Audiences, channels and timing for communication beyond the Action.'), h(2, 'Audiences'), ul('Researchers', 'Practitioners', 'Policymakers', 'Communities and civil society'), h(2, 'Channels'), ul('Website and newsletter', 'Conferences', 'Policy briefs')), name: 'Approved by WG3', kind: 'approval', hoursAgo: 200 }] });
    await tx`update resources set locked = true where id = ${docComm}`;
    const docCharter = await document(tx, { kind: 'document', title: 'Internal communication charter', by: 'katarina', group: 'wg4', vis: 'action', actionLevel: 'comment', category: 'Policy documents', tags: ['communication', 'charter'],
      versions: [{ by: 'katarina', json: doc(h(1, 'Internal communication charter'), p('How we communicate inside SystOHm.'), h(2, 'Principles'), ul('Use topic channels for discussions, not email chains', 'Record decisions in the decision register', 'Respect time zones and quiet hours', 'Plain English; avoid jargon')), hoursAgo: 150 }] });
    const docGlossary = await document(tx, { kind: 'document', title: 'Glossary of systems thinking terms', by: 'katarina', group: 'wg4', vis: 'selected_groups', shared: ['wg1', 'wg2'], category: 'Systems thinking tools', tags: ['glossary', 'shared'],
      versions: [{ by: 'katarina', json: doc(h(1, 'Glossary of systems thinking terms'), p('A shared glossary maintained by WG4 and referenced by WG1 and WG2 — one resource, no copies.'), h(2, 'Feedback loop'), p('A closed chain of causal relationships.'), h(2, 'Leverage point'), p('A place in a system where a small change can lead to large shifts.')), hoursAgo: 80 }] });
    const docPrivate = await document(tx, { kind: 'document', title: 'Private notes — reviewer ideas', by: 'hanna', group: null, vis: 'private',
      versions: [{ by: 'hanna', json: doc(h(1, 'Private notes'), p('Only Hanna can see this document. Used by acceptance test 8.')), hoursAgo: 10 }] });
    const docGuest = await document(tx, { kind: 'document', title: 'Evaluation framework — external review copy', by: 'nadia', group: 'wg3', vis: 'external', parent: f3,
      versions: [{ by: 'nadia', json: doc(h(1, 'Evaluation framework'), p('Shared with an external reviewer for comments.')), hoursAgo: 40 }] });
    await tx`insert into resource_grants(resource_id, user_id, level, granted_by, expires_at) values (${f3}, ${U.guest}, 'comment', ${U.nadia}, ${at(180)})`;
    const minutesDoc = await document(tx, { kind: 'document', title: 'Minutes — WG1 kick-off meeting', by: 'aiko', group: 'wg1', category: 'Meeting documentation',
      versions: [{ by: 'aiko', json: doc(h(1, 'Minutes — WG1 kick-off meeting'), p(t('Attendance: ', ['bold']), 'Jonas Velde, Aiko Brandt, Hanna Kowal, Pieter van Dam, Inês Duarte'), h(2, 'Decisions'), ul('Adopt the JBI scoping review methodology', 'Meet monthly on the first Tuesday'), h(2, 'Action items'), tasks(['Hanna — draft search strategy', true], ['Pieter — set up screening tool', false])), hoursAgo: 500 }] });

    // links between resources
    await tx`insert into resource_links(from_id, to_id, relation, created_by) values (${docProtocol}, ${docGlossary}, 'references', ${U.jonas}), (${docProtocol}, ${del1}, 'supports', ${U.jonas})`;

    // ---------- channels & messages ----------
    const wg1gen = await channel(tx, { title: 'general', by: 'jonas', group: 'wg1', topic: 'Everything WG1 — introductions, logistics, quick questions.' });
    const wg1methods = await channel(tx, { title: 'methods-and-tools', by: 'aiko', group: 'wg1', topic: 'Discussion of systems thinking tools and review methods.' });
    const wg2gen = await channel(tx, { title: 'general', by: 'sara', group: 'wg2', topic: 'WG2 general discussion.' });
    const wg3gen = await channel(tx, { title: 'general', by: 'nadia', group: 'wg3', topic: 'WG3 general discussion.' });
    const wg4gen = await channel(tx, { title: 'general', by: 'katarina', group: 'wg4', topic: 'WG4 general discussion.' });
    const wg5gen = await channel(tx, { title: 'general', by: 'ilse', group: 'wg5', topic: 'WG5 general discussion.' });
    await channel(tx, { title: 'general', by: 'chair', group: 'mc', topic: 'Management Committee coordination.' });
    const yriCh = await channel(tx, { title: 'mentoring', by: 'yusuf', group: 'yri', topic: 'Mentoring and networking for YRIs.' });
    const hub = await channel(tx, { title: 'cross-wg-lounge', by: 'coord', group: null, vis: 'action', type: 'hub', topic: 'Open space for updates and questions across Working Groups.' });

    const m1 = await msg(tx, wg1gen, 'jonas', 'Welcome to the WG1 workspace! Please introduce yourselves and add your expertise to your profile so others can find you.', 200, { pinned: true });
    await msg(tx, wg1gen, 'hanna', 'Hi all — Hanna from the Balkan Centre for Systems Research. I work on causal loop diagrams for food systems.', 190);
    await msg(tx, wg1gen, 'pieter', 'Hello! Pieter here, data science and knowledge graphs. Happy to help with screening tooling.', 185);
    const q1 = await msg(tx, wg1methods, 'hanna', 'Question: should the scoping review include grey literature from national One Health platforms? @[Jonas Velde](' + U.jonas + ')', 26, { question: true });
    await msg(tx, wg1methods, 'jonas', 'Good point — I think yes, but we need a clear source list. Can you draft one?', 24, { thread: q1 });
    await msg(tx, wg1methods, 'ines', 'WG2 compiled a list of national platforms for the gap analysis; I can share it here.', 20, { thread: q1 });
    const q2 = await msg(tx, wg1methods, 'pieter', 'Does anyone have experience with Rayyan versus ASReview for screening?', 5, { question: true });
    await tx`insert into mentions(mentioned_user_id, mentioned_by, resource_id, message_id, excerpt) values (${U.jonas}, ${U.hanna}, ${wg1methods}, ${q1}, 'Question: should the scoping review include grey literature…')`;
    await tx`insert into message_reactions(message_id, user_id, emoji) values (${m1}, ${U.hanna}, '👍'), (${m1}, ${U.pieter}, '👍'), (${m1}, ${U.ines}, '✅')`;
    const pollMsg = await msg(tx, wg1gen, 'aiko', 'Poll: which day works best for our monthly WG1 call?', 48);
    const [poll] = await tx`insert into polls(message_id, question, options) values (${pollMsg}, 'Which day works best for our monthly WG1 call?', '{"Tuesday","Wednesday","Thursday"}') returning id`;
    await tx`insert into poll_votes(poll_id, user_id, option_idx) values (${poll.id}, ${U.jonas}, 0), (${poll.id}, ${U.hanna}, 0), (${poll.id}, ${U.pieter}, 2)`;
    await msg(tx, wg2gen, 'sara', 'The draft collaboration gap framework is in Documents. Comments welcome before Friday.', 60);
    await msg(tx, wg2gen, 'ana', 'I uploaded the first draft of the survey questionnaire to the repository.', 50);
    await msg(tx, wg3gen, 'nadia', 'The external communication plan was approved and is now locked. Thanks everyone!', 190, { pinned: true });
    await msg(tx, wg4gen, 'katarina', 'Reminder: the internal communication charter is open for comments from all Working Groups.', 140);
    await msg(tx, wg4gen, 'coord', 'I have mapped the open cross-WG requests on the coordination dashboard — two need responders.', 12);
    await msg(tx, hub, 'coord', 'Welcome to the cross-WG lounge. Use structured collaboration requests in the Hub for anything that needs a tracked response.', 160, { pinned: true });
    await msg(tx, hub, 'nadia', 'WG3 update: we are collecting stories for the first newsletter — share yours via the Hub request.', 30);
    await msg(tx, wg5gen, 'ilse', 'Welcome to WG5. We will start by collecting where the other Working Groups need integration support.', 50);
    await msg(tx, yriCh, 'yusuf', 'Mentoring sign-up for the first cohort is open until the end of the month.', 70);

    // direct messages (private, explicit grants)
    const dm = await channel(tx, { title: 'Inês Duarte, Jonas Velde', by: 'ines', vis: 'private', type: 'dm', dmKey: [U.ines, U.jonas].sort().join(':') });
    await tx`insert into resource_grants(resource_id, user_id, level, granted_by) values (${dm}, ${U.jonas}, 'edit', ${U.ines})`;
    await msg(tx, dm, 'ines', 'Hi Jonas, I left a few edits in the protocol — mostly in the eligibility criteria.', 19);
    await msg(tx, dm, 'jonas', 'Thanks Inês, I will review them tomorrow.', 18);

    // ---------- tasks ----------
    await task(tx, { title: 'Draft source list for grey literature', by: 'jonas', group: 'wg1', responsible: 'hanna', status: 'in_progress', priority: 'high', due: 5, project: proj1, origin: wg1methods, description: 'Created from the discussion in #methods-and-tools.' });
    await task(tx, { title: 'Pilot screening on 50 records', by: 'jonas', group: 'wg1', responsible: 'pieter', assignees: ['hanna'], status: 'completed', due: -3, project: proj1, deliverable: del1 });
    await task(tx, { title: 'Calibrate data extraction form', by: 'jonas', group: 'wg1', responsible: 'hanna', assignees: ['ines'], status: 'planned', due: 14, project: proj1, deliverable: del1,
      checklist: [{ text: 'Draft fields', done: true }, { text: 'Test on 5 studies', done: false }, { text: 'Agree on final version', done: false }] });
    await task(tx, { title: 'Review scoping review protocol', by: 'jonas', group: 'wg1', responsible: 'aiko', status: 'under_review', due: 2, deliverable: del1 });
    await task(tx, { title: 'Set up screening tool accounts', by: 'jonas', group: 'wg1', responsible: 'pieter', status: 'awaiting_input', due: -2, priority: 'high' });
    await task(tx, { title: 'Finalise gap analysis dimensions', by: 'sara', group: 'wg2', responsible: 'ines', status: 'in_progress', due: 9 });
    await task(tx, { title: 'Translate survey into Portuguese', by: 'sara', group: 'wg2', responsible: 'ana', status: 'proposed', due: 30, priority: 'low' });
    await task(tx, { title: 'Pilot the survey with five partners', by: 'sara', group: 'wg2', responsible: 'samuel', status: 'planned', due: 21 });
    await task(tx, { title: 'Collect stories for newsletter #1', by: 'nadia', group: 'wg3', responsible: 'luka', status: 'in_progress', due: 12 });
    await task(tx, { title: 'Prepare social media guidelines', by: 'nadia', group: 'wg3', responsible: 'olivier', status: 'on_hold', due: 45 });
    await task(tx, { title: 'Map communication channels across WGs', by: 'katarina', group: 'wg4', responsible: 'coord', assignees: ['eva'], status: 'in_progress', due: 7, deliverable: del2 });
    await task(tx, { title: 'Draft network viability indicators', by: 'katarina', group: 'wg4', responsible: 'felix', status: 'planned', due: -6, priority: 'urgent' });
    await task(tx, { title: 'Collect feedback on the communication charter', by: 'katarina', group: 'wg4', responsible: 'eva', status: 'completed', due: -10, deliverable: del2 });
    await task(tx, { title: 'List integration needs of WG1 to WG4', by: 'ilse', group: 'wg5', responsible: 'mateus', status: 'in_progress', due: 14 });
    await task(tx, { title: 'Draft an outline for tracking impact', by: 'ilse', group: 'wg5', responsible: 'ilse', status: 'planned', due: 30 });
    await task(tx, { title: 'Organise first YRI mentoring session', by: 'yusuf', group: 'yri', responsible: 'yusuf', assignees: ['ana'], status: 'planned', due: 18 });

    // ---------- meetings ----------
    const meet1 = await meeting(tx, { title: 'WG1 monthly call', by: 'jonas', group: 'wg1', type: 'wg', start: at(2, 13), minutes: 60, participants: ['aiko', 'hanna', 'pieter', 'ines'], video: 'https://meet.example.org/wg1-monthly', description: 'Monthly WG1 coordination call.' });
    await tx`insert into meeting_agenda_items(meeting_id, position, title, owner_id, duration_minutes, source_resource_id) values
      (${meet1}, 1, 'Welcome and updates', ${U.jonas}, 5, null), (${meet1}, 2, 'Protocol review status', ${U.aiko}, 20, ${docProtocol}),
      (${meet1}, 3, 'Grey literature sources', ${U.hanna}, 20, null), (${meet1}, 4, 'AOB', null, 10, null)`;
    const meet2 = await meeting(tx, { title: 'Cross-WG methods alignment (WG1 × WG2)', by: 'coord', group: 'wg2', type: 'cross_wg', vis: 'selected_groups', shared: ['wg1'], start: at(6, 14), minutes: 90,
      participants: ['jonas', 'sara', 'ines', 'hanna'], video: 'https://meet.example.org/methods', description: 'Align the selection of systems thinking methodologies between WG1 and WG2.' });
    await tx`insert into meeting_agenda_items(meeting_id, position, title, owner_id, duration_minutes) values
      (${meet2}, 1, 'WG1 needs for methodology selection', ${U.jonas}, 25), (${meet2}, 2, 'WG2 bridging method shortlist', ${U.sara}, 30), (${meet2}, 3, 'Agree next steps and owners', ${U.coord}, 20)`;
    const meet0 = await meeting(tx, { title: 'WG1 kick-off meeting', by: 'jonas', group: 'wg1', type: 'wg', start: at(-25, 13), minutes: 90, participants: ['aiko', 'hanna', 'pieter', 'ines'], status: 'held' });
    await tx`update meetings set minutes_doc_id = ${minutesDoc} where resource_id = ${meet0}`;
    await tx`update meeting_participants set attended = true, rsvp = 'yes' where meeting_id = ${meet0}`;
    await meeting(tx, { title: 'Management Committee meeting', by: 'chair', group: 'mc', type: 'mc', start: at(20, 9), minutes: 180, participants: ['vice', 'jonas', 'sara', 'nadia', 'katarina', 'hanna'], location: 'Hybrid — Brussels and online' });
    await meeting(tx, { title: 'Training School: participatory systems modelling (example)', by: 'yusuf', group: 'yri', type: 'training_school', vis: 'action', start: at(120, 8), minutes: 60 * 8 * 3, participants: [], location: 'To be confirmed', description: 'Example event for the demonstration calendar.' });
    await meeting(tx, { title: 'STSM application deadline (example)', by: 'coord', group: null, type: 'deadline', vis: 'action', start: at(35, 12), minutes: 0, participants: [], description: 'Example deadline — check official COST dates.' });
    const pollMeet = await meeting(tx, { title: 'WG3 newsletter planning', by: 'nadia', group: 'wg3', type: 'wg', start: at(9, 10), minutes: 60, participants: ['olivier', 'luka', 'yusuf'], status: 'planning' });
    for (const d of [8, 9, 10]) {
      const [o] = await tx`insert into meeting_time_options(meeting_id, starts_at, ends_at) values (${pollMeet}, ${at(d, 10)}, ${at(d, 11)}) returning id`;
      await tx`insert into meeting_time_votes(option_id, user_id, availability) values (${o.id}, ${U.olivier}, ${d === 9 ? 'yes' : 'maybe'})`;
    }

    // ---------- decisions ----------
    const dec1 = await resource(tx, { kind: 'decision', title: 'Adopt the JBI methodology for the WG1 scoping review', by: 'jonas', group: 'wg1', vis: 'action', searchText: 'scoping review methodology JBI' });
    await tx`insert into decisions(resource_id, decision_type, decision_body, rationale, outcome, decision_status, decided_on, proposed_by_user, proposed_by_group, meeting_id, implementation_owner_id)
             values (${dec1}, 'group', 'The WG1 scoping review follows the JBI methodology for scoping reviews and reports according to PRISMA-ScR.', 'A recognised, transparent methodology improves comparability and reporting quality.', 'Approved unanimously by members present.', 'approved', ${dateOnly(-25)}, ${U.jonas}, ${groups.wg1}, ${meet0}, ${U.hanna})`;
    await tx`insert into resource_links(from_id, to_id, relation, created_by) values (${dec1}, ${docProtocol}, 'implements', ${U.jonas}), (${dec1}, ${del1}, 'supports', ${U.jonas})`;
    const dec2 = await resource(tx, { kind: 'decision', title: 'Use topic channels instead of email for WG discussions', by: 'katarina', group: 'wg4', vis: 'action' });
    await tx`insert into decisions(resource_id, decision_type, decision_body, rationale, outcome, decision_status, decided_on, proposed_by_user, proposed_by_group)
             values (${dec2}, 'informal', 'Working Group discussions take place in topic channels on SystOHm Connect rather than in email threads. Email is kept for formal notices.', 'Reduce email overload and keep discussions searchable.', 'Agreed informally; to be confirmed in the charter.', 'approved', ${dateOnly(-12)}, ${U.katarina}, ${groups.wg4})`;
    const dec3 = await resource(tx, { kind: 'decision', title: '[Example] Approval of the communication charter', by: 'chair', group: 'mc', vis: 'action' });
    await tx`insert into decisions(resource_id, decision_type, decision_body, rationale, decision_status, proposed_by_user, proposed_by_group, voting_closes_at, procedure_note)
             values (${dec3}, 'mc', 'The Management Committee is asked to approve the internal communication charter prepared by WG4.', 'The charter affects all Working Groups.', 'consultation', ${U.katarina}, ${groups.wg4}, ${at(14)},
                     'Formal MC decisions follow the applicable COST rules; this register documents the procedure and does not replace it.')`;

    // ---------- collaboration requests ----------
    const reqCh = await channel(tx, { title: 'Request: selection of systems thinking methodologies', by: 'jonas', group: 'wg1', vis: 'selected_groups', type: 'request', shared: ['wg2'] });
    const req1 = await resource(tx, { kind: 'collab_request', title: 'Input on the selection of systems thinking methodologies', by: 'jonas', group: 'wg1', vis: 'selected_groups', shared: ['wg2'],
      description: 'WG1 needs WG2 expertise to choose which systems thinking methodologies the scoping review should treat as core categories, aligned with WG2’s bridging method selection.' });
    await tx`update resource_groups set level = 'edit' where resource_id in (${req1}, ${reqCh})`;
    await tx`insert into collab_requests(resource_id, requesting_group_id, request_type, expected_contribution, priority, due_date, request_status, channel_id)
             values (${req1}, ${groups.wg1}, 'expertise', 'A short list of recommended methodology categories with definitions, and a 30-minute review of the protocol section.', 'high', ${dateOnly(10)}, 'in_progress', ${reqCh})`;
    await tx`insert into collab_request_targets(request_id, group_id, response_status) values (${req1}, ${groups.wg2}, 'accepted')`;
    await tx`insert into collab_request_people(request_id, user_id, side) values (${req1}, ${U.jonas}, 'requester'), (${req1}, ${U.ines}, 'responder'), (${req1}, ${U.sara}, 'responder')`;
    await tx`insert into resource_links(from_id, to_id, relation, created_by) values (${req1}, ${docProtocol}, 'related', ${U.jonas}), (${req1}, ${meet2}, 'related', ${U.coord})`;
    await msg(tx, reqCh, 'jonas', 'Thanks WG2 for accepting. The relevant protocol section is linked on the request.', 40);
    await msg(tx, reqCh, 'ines', 'We will bring a shortlist to the cross-WG methods meeting.', 22);
    const reqCh2 = await channel(tx, { title: 'Request: review of the newsletter plan', by: 'nadia', group: 'wg3', vis: 'selected_groups', type: 'request', shared: ['wg4'] });
    const req2 = await resource(tx, { kind: 'collab_request', title: 'Review of the newsletter plan', by: 'nadia', group: 'wg3', vis: 'selected_groups', shared: ['wg4'],
      description: 'WG3 asks WG4 to review whether the newsletter plan fits the internal communication charter.' });
    await tx`insert into collab_requests(resource_id, requesting_group_id, request_type, expected_contribution, priority, due_date, request_status, channel_id)
             values (${req2}, ${groups.wg3}, 'review', 'Comments on the plan within two weeks.', 'normal', ${dateOnly(-1)}, 'open', ${reqCh2})`;
    await tx`insert into collab_request_targets(request_id, group_id) values (${req2}, ${groups.wg4})`;
    await tx`insert into collab_request_people(request_id, user_id, side) values (${req2}, ${U.nadia}, 'requester')`;
    await tx`insert into resource_dependencies(from_id, to_id, note, status, created_by) values (${del1}, ${req1}, 'Deliverable depends on WG2 methodology input', 'open', ${U.coord}), (${del1}, ${proj2}, 'The report draws on the joint methods catalogue', 'open', ${U.coord})`;

    // ---------- announcements ----------
    const ann1 = await resource(tx, { kind: 'announcement', title: 'Welcome to SystOHm Connect', by: 'chair', group: null, vis: 'action' });
    await tx`insert into announcements(resource_id, body, importance, publish_at, published_at, requires_ack)
             values (${ann1}, ${'Dear colleagues,\n\nSystOHm Connect is our shared workspace for the four years of the Action. Please complete your profile, set your time zone and join the discussions of your Working Groups.\n\nThis is a demonstration environment with fictional people and content.\n\nProf. Mira Halden (fictional), Action Chair'}, 'important', ${at(-5)}, ${at(-5)}, true)`;
    await tx`insert into announcement_acks(announcement_id, user_id) values (${ann1}, ${U.jonas}), (${ann1}, ${U.sara}), (${ann1}, ${U.katarina})`;
    const ann2 = await resource(tx, { kind: 'announcement', title: 'WG3: newsletter story collection is open', by: 'nadia', group: 'wg3', vis: 'action' });
    await tx`insert into announcements(resource_id, body, importance, publish_at, published_at) values (${ann2}, 'Share stories from your One Health work for the first newsletter via the Cross-WG Hub.', 'normal', ${at(-1)}, ${at(-1)})`;

    // ---------- systems thinking map ----------
    const mapId = await resource(tx, { kind: 'map', title: 'Antimicrobial use — causal loop diagram (example)', by: 'hanna', group: 'wg1', category: 'Systems thinking tools', tags: ['causal loop', 'AMR'],
      description: 'Fictional example illustrating reinforcing and balancing feedback loops.' });
    const nodes = [
      { id: 'n1', type: 'variable', position: { x: 60, y: 60 }, data: { label: 'Antimicrobial use in livestock', description: 'Volume of antimicrobials administered.', color: '#C2613A' } },
      { id: 'n2', type: 'variable', position: { x: 420, y: 40 }, data: { label: 'Resistant bacteria in environment', description: '', color: '#5F8A4B' } },
      { id: 'n3', type: 'variable', position: { x: 460, y: 300 }, data: { label: 'Treatment failures', description: '', color: '#7A5A9A' } },
      { id: 'n4', type: 'variable', position: { x: 80, y: 320 }, data: { label: 'Perceived disease pressure', description: '', color: '#B98A23' } },
      { id: 'n5', type: 'variable', position: { x: 250, y: 470 }, data: { label: 'Stewardship programmes', description: 'Policy lever (leverage point).', color: '#1F5A52' } },
      { id: 'l1', type: 'loop', position: { x: 270, y: 190 }, data: { label: 'R1', loopType: 'reinforcing', description: 'Resistance spiral' } },
    ];
    const edges = [
      { id: 'e1', source: 'n1', target: 'n2', type: 'causal', data: { polarity: '+' } },
      { id: 'e2', source: 'n2', target: 'n3', type: 'causal', data: { polarity: '+' } },
      { id: 'e3', source: 'n3', target: 'n4', type: 'causal', data: { polarity: '+' } },
      { id: 'e4', source: 'n4', target: 'n1', type: 'causal', data: { polarity: '+', delay: true } },
      { id: 'e5', source: 'n5', target: 'n1', type: 'causal', data: { polarity: '−' } },
    ];
    await tx`insert into maps(resource_id, map_type, snapshot) values (${mapId}, 'causal_loop', ${tx.json({ nodes, edges } as never)})`;
    await tx`update resources set search_text = ${nodes.map((n) => n.data.label + ' ' + (n.data.description ?? '')).join(' ')} where id = ${mapId}`;

    // ---------- custom database ----------
    const dbId = await resource(tx, { kind: 'database', title: 'Systems thinking tools inventory', by: 'hanna', group: 'wg1', project: proj1, description: 'Structured inventory of tools identified in the review.' });
    // Same format as databases created in the interface (src/lib/database-model.ts).
    const PALETTE = ['#AA4927', '#765A0F', '#2C6B43', '#1E40AF', '#6B4C9A', '#9C3D5A', '#5A665E', '#1F7A70'];
    const opts = (labels: string[]) => labels.map((label, i) => ({ id: `o${i + 1}`, label, color: PALETTE[i % PALETTE.length] }));
    const typeOpts = opts(['Qualitative', 'Quantitative', 'Participatory', 'Mixed']);
    const statusOpts = opts(['To assess', 'Assessed', 'Piloted']);
    const wgOpts = opts(['WG1', 'WG2', 'WG3', 'WG4', 'WG5']);
    const oid = (o: { id: string; label: string }[], label: string) => o.find((x) => x.label === label)!.id;
    const fields = [
      { id: 'title', name: 'Tool', type: 'text' }, { id: 'type', name: 'Type', type: 'select', options: typeOpts },
      { id: 'status', name: 'Review status', type: 'select', options: statusOpts }, { id: 'owner', name: 'Assessor', type: 'member' },
      { id: 'groups', name: 'Relevant WGs', type: 'multi_select', options: wgOpts }, { id: 'pilot', name: 'Pilot date', type: 'date' },
      { id: 'open', name: 'Open source', type: 'checkbox' }, { id: 'url', name: 'Website', type: 'url' },
      { id: 'cost', name: 'Licence cost', type: 'number', numberFormat: 'euro' },
      { id: 'score', name: 'Cost per pilot site', type: 'formula', formula: '{Licence cost} / 5' },
    ];
    const views = [
      { id: 'v1', name: 'All tools', type: 'table', filters: [], sorts: [{ fieldId: 'title', dir: 'asc' }] },
      { id: 'v2', name: 'By status', type: 'kanban', filters: [], sorts: [], groupBy: 'status' },
      { id: 'v3', name: 'Pilot calendar', type: 'calendar', filters: [], sorts: [], dateField: 'pilot' },
      { id: 'v4', name: 'Gallery', type: 'gallery', filters: [], sorts: [] },
    ];
    await tx`insert into databases(resource_id, fields, views) values (${dbId}, ${tx.json(fields as never)}, ${tx.json(views as never)})`;
    const rec = (title: string, type: string, status: string, owner: string, groups: string[], pilot: string | null, open: boolean, cost: number, url?: string) => ({
      title, type: oid(typeOpts, type), status: oid(statusOpts, status), owner: [owner], groups: groups.map((g) => oid(wgOpts, g)),
      ...(pilot ? { pilot: { start: pilot } } : {}), open, cost, ...(url ? { url } : {}),
    });
    const recs = [
      rec('Causal loop diagramming', 'Qualitative', 'Assessed', U.hanna, ['WG1', 'WG2'], dateOnly(20), true, 0),
      rec('Group model building', 'Participatory', 'Piloted', U.ines, ['WG1', 'WG2'], dateOnly(-10), true, 0),
      rec('System dynamics simulation', 'Quantitative', 'To assess', U.jonas, ['WG1'], dateOnly(45), false, 1500),
      rec('Social network analysis', 'Quantitative', 'To assess', U.pieter, ['WG4'], dateOnly(60), true, 0, 'https://example.org/sna'),
      rec('Rich pictures', 'Qualitative', 'Assessed', U.aiko, ['WG3'], null, true, 0),
    ];
    let pos = 0;
    for (const r of recs) await tx`insert into db_records(database_id, values, position, created_by, updated_by) values (${dbId}, ${tx.json(r as never)}, ${pos++}, ${U.hanna}, ${U.hanna})`;

    // ---------- workspace page ----------
    const pageId = await resource(tx, { kind: 'page', title: 'How WG4 works', by: 'katarina', group: 'wg4' });
    await tx`insert into pages(resource_id, icon, layout) values (${pageId}, '🧭', ${tx.json({ blocks: [
      { id: 'b1', type: 'text', w: 2, content: '## Welcome to WG4\nWG4 structures the network and keeps communication flowing between Working Groups. This page was built with the visual page editor.' },
      { id: 'b2', type: 'tasks', w: 1, title: 'Open WG4 tasks' },
      { id: 'b3', type: 'meetings', w: 1, title: 'Upcoming meetings' },
      { id: 'b4', type: 'documents', w: 2, title: 'Key documents' },
    ] } as never)})`;

    // ---------- contribution credits (CRediT) ----------
    await tx`insert into contribution_credits(resource_id, user_id, credit_role, recorded_by) values
      (${docProtocol}, ${U.jonas}, 'Conceptualization', ${U.jonas}), (${docProtocol}, ${U.hanna}, 'Methodology', ${U.jonas}),
      (${docProtocol}, ${U.ines}, 'Writing – review & editing', ${U.jonas})`;

    // ---------- notifications ----------
    await tx`insert into notifications(user_id, type, title, body, resource_id, link, actor_id, created_at) values
      (${U.jonas}, 'mention', 'Hanna Kowal mentioned you in #methods-and-tools', 'Question: should the scoping review include grey literature…', ${wg1methods}, ${'/messages/' + wg1methods}, ${U.hanna}, ${at(-1)}),
      (${U.ines}, 'collab_request', 'WG1 requested input from WG2', 'Input on the selection of systems thinking methodologies', ${req1}, ${'/hub/requests/' + req1}, ${U.jonas}, ${at(-2)}),
      (${U.aiko}, 'review_request', 'Review requested: Scoping review protocol', null, ${docProtocol}, ${'/docs/' + docProtocol}, ${U.jonas}, ${at(-0.8)}),
      (${U.hanna}, 'task_assigned', 'You are responsible for: Draft source list for grey literature', null, null, '/tasks', ${U.jonas}, ${at(-1)})`;

    // ---------- activity feed ----------
    await act(tx, 'jonas', 'created', docProtocol, 'wg1', 'created the scoping review protocol', 300);
    await act(tx, 'ines', 'edited', docProtocol, 'wg1', 'saved version "Version for WG review" of the scoping review protocol', 20);
    await act(tx, 'jonas', 'requested_review', docProtocol, 'wg1', 'requested a review of the scoping review protocol', 19);
    await act(tx, 'jonas', 'created', req1, 'wg1', 'asked WG2 for input on the selection of systems thinking methodologies', 45);
    await act(tx, 'ines', 'accepted', req1, 'wg2', 'accepted the request on behalf of WG2', 40);
    await act(tx, 'nadia', 'approved', docComm, 'wg3', 'approved the external communication and dissemination plan', 200);
    await act(tx, 'katarina', 'shared', docGlossary, 'wg4', 'shared the glossary with WG1 and WG2', 80);
    await act(tx, 'hanna', 'uploaded', null, 'wg1', 'uploaded a new version of the search strategy', 30);
    await act(tx, 'coord', 'created', meet2, 'wg2', 'scheduled the cross-WG methods alignment meeting', 15);
    await act(tx, 'eva', 'completed', null, 'wg4', 'completed "Collect feedback on the communication charter"', 48);
    await act(tx, 'chair', 'published', ann1, null, 'published "Welcome to SystOHm Connect"', 120);
    await act(tx, 'ana', 'uploaded', null, 'wg2', 'uploaded the draft collaboration gap survey', 50);
    await auditAs(tx, 'chair', 'role.assigned', null, { user: 'Lina Okafor-Berg', role: 'coordinator' });
    await auditAs(tx, 'nadia', 'resource.shared', f3, { user: 'Robin Faye (guest)', level: 'comment', expires: at(180) });
    await auditAs(tx, 'nadia', 'document.approved', docComm, { status: 'approved', locked: true });
    void docGap; void docCharter; void docGuest; void docPrivate; void ms1;
  });

  await sql`select setval(pg_get_serial_sequence('activity_events','id'), (select max(id) from activity_events))`;
  console.log(`Demo data created. Sign in with any demo account, password: ${DEMO_PASSWORD}`);
}

main().then(() => sql.end()).catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
