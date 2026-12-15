import 'server-only';
import { ZipArchive } from 'archiver';
import { PassThrough, Readable } from 'node:stream';
import { asUser } from './db';
import { audit } from './events';
import { jsonToHtml, jsonToMarkdown } from './editor/convert';
import { getObject } from './storage';
import { mapToSvg } from './map-svg';
import type { MapSnapshot } from './map-model';

/**
 * Complete workspace export in open, documented formats (JSON, CSV, Markdown, HTML, SVG and the original files).
 *
 * Everything is read inside one `asUser` transaction, so the archive contains exactly what the requesting
 * account may read under row-level security — nothing more. Internal identifiers (UUIDs) are kept as
 * persistent identifiers, so references between records remain resolvable after the platform is retired.
 */
type Row = Record<string, unknown>;
const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : Array.isArray(v) ? v.join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
  const g = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(g) ? `"${g.replace(/"/g, '""')}"` : g;
};
export function toCsv(rows: Row[], cols?: string[]) {
  const c = cols ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return '﻿' + [c.join(','), ...rows.map((r) => c.map((k) => csvCell(r[k])).join(','))].join('\r\n') + '\r\n';
}
const slug = (s: string) => s.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'item';
const j = (v: unknown) => JSON.stringify(v, null, 2);

export async function workspaceExport(user: { id: string; name: string }, opts: { files: boolean }) {
  const data = await asUser(user.id, async (tx) => {
    const resources = await tx<Row[]>`
      select r.id, r.kind::text, r.title, r.description, g.code as group_code, r.project_id, r.parent_id, r.visibility::text, r.status, r.category,
             r.tags, r.doi, r.licence, r.citation, r.data_classification, r.locked, app.display_name(r.created_by) as created_by,
             r.created_at, r.updated_at, r.archived_at, r.metadata
        from resources r left join groups g on g.id = r.owner_group_id
       where r.deleted_at is null order by r.kind, r.created_at`;
    const groups = await tx<Row[]>`select id, code, slug, kind::text, name, description, objectives, archived_at, created_at from groups order by sort_order, code`;
    const members = await tx<Row[]>`
      select p.user_id as id, p.full_name, p.academic_title, i.name as institution, p.country, p.discipline, p.orcid, p.expertise,
             (select string_agg(g.code || ':' || m.role::text, '; ' order by g.code) from group_memberships m join groups g on g.id = m.group_id where m.user_id = p.user_id) as groups
        from profiles p left join institutions i on i.id = p.institution_id order by p.full_name`;
    const documents = await tx<Row[]>`
      select d.resource_id as id, r.title, r.status, d.content_json, d.word_count, d.last_edited_at, app.display_name(d.last_edited_by) as last_edited_by
        from documents d join resources r on r.id = d.resource_id where r.deleted_at is null`;
    const docVersions = await tx<Row[]>`
      select v.resource_id, v.version_number, v.name, v.kind, v.content_json, app.display_name(v.created_by) as created_by, v.created_at
        from document_versions v join resources r on r.id = v.resource_id where r.deleted_at is null order by v.resource_id, v.version_number`;
    const files = await tx<Row[]>`
      select v.resource_id, r.title, v.id as version_id, v.version_number, v.filename, v.mime_type, v.size_bytes, v.sha256, v.scan_status, v.storage_key,
             v.change_note, app.display_name(v.uploaded_by) as uploaded_by, v.uploaded_at, (f.current_version_id = v.id) as is_current
        from file_versions v join resources r on r.id = v.resource_id join files f on f.resource_id = v.resource_id
       where r.deleted_at is null order by v.resource_id, v.version_number`;
    const tasks = await tx<Row[]>`
      select t.resource_id as id, r.title, g.code as group_code, t.task_status, t.priority, app.display_name(t.responsible_id) as responsible,
             (select string_agg(app.display_name(a.user_id), '; ') from task_assignees a where a.task_id = t.resource_id) as assignees,
             t.start_date::text, t.due_date::text, t.completed_at, t.milestone_id, t.deliverable_id, t.parent_task_id, t.checklist
        from tasks t join resources r on r.id = t.resource_id left join groups g on g.id = r.owner_group_id where r.deleted_at is null order by t.due_date nulls last`;
    const meetings = await tx<Row[]>`
      select m.resource_id as id, r.title, g.code as group_code, m.meeting_type, m.meeting_status, m.starts_at, m.ends_at, m.timezone, m.location,
             m.agenda_doc_id, m.minutes_doc_id,
             (select json_agg(json_build_object('position', a.position, 'title', a.title, 'notes', a.notes, 'outcome', a.outcome) order by a.position) from meeting_agenda_items a where a.meeting_id = m.resource_id) as agenda,
             (select json_agg(json_build_object('name', app.display_name(p.user_id), 'rsvp', p.rsvp, 'attended', p.attended, 'role', p.role)) from meeting_participants p where p.meeting_id = m.resource_id) as participants
        from meetings m join resources r on r.id = m.resource_id left join groups g on g.id = r.owner_group_id where r.deleted_at is null order by m.starts_at nulls last`;
    const decisions = await tx<Row[]>`
      select d.resource_id as id, r.title, g.code as group_code, d.decision_type, d.decision_status, d.decided_on::text, d.decision_body, d.rationale, d.outcome,
             d.procedure_note, d.meeting_id, d.supersedes_id, app.display_name(d.implementation_owner_id) as implementation_owner
        from decisions d join resources r on r.id = d.resource_id left join groups g on g.id = r.owner_group_id where r.deleted_at is null order by d.decided_on nulls last`;
    const deliverables = await tx<Row[]>`
      select d.resource_id as id, d.code, r.title, g.code as responsible_group, app.display_name(d.responsible_user_id) as responsible, d.due_date::text, gp.code as grant_period,
             d.progress_method, d.manual_progress, d.final_output_id, d.is_official, d.official_source, r.status
        from deliverables d join resources r on r.id = d.resource_id left join groups g on g.id = d.responsible_group_id left join grant_periods gp on gp.id = d.grant_period_id
       where r.deleted_at is null order by d.due_date nulls last`;
    const milestones = await tx<Row[]>`
      select m.resource_id as id, m.code, r.title, m.due_date::text, m.achieved_at, m.deliverable_id from milestones m join resources r on r.id = m.resource_id where r.deleted_at is null order by m.due_date nulls last`;
    const grantPeriods = await tx<Row[]>`select code, name, starts_on::text, ends_on::text, notes from grant_periods order by starts_on`;
    const messages = await tx<Row[]>`
      select m.id, m.channel_id, r.title as channel, m.thread_root_id, app.display_name(m.author_id) as author, m.body, m.created_at, m.edited_at
        from messages m join resources r on r.id = m.channel_id where m.deleted_at is null and r.deleted_at is null order by m.channel_id, m.created_at`;
    const comments = await tx<Row[]>`
      select c.id, c.resource_id, c.parent_id, c.kind, c.anchor_text, c.body, app.display_name(c.created_by) as author, c.created_at, c.resolved_at
        from comments c join resources r on r.id = c.resource_id where c.deleted_at is null and r.deleted_at is null order by c.created_at`;
    const pages = await tx<Row[]>`select p.resource_id as id, r.title, p.icon, p.layout from pages p join resources r on r.id = p.resource_id where r.deleted_at is null`;
    const databases = await tx<Row[]>`
      select d.resource_id as id, r.title, d.fields, d.views,
             coalesce((select json_agg(json_build_object('id', x.id, 'values', x.values, 'created_at', x.created_at, 'updated_at', x.updated_at) order by x.position) from db_records x where x.database_id = d.resource_id), '[]') as records
        from databases d join resources r on r.id = d.resource_id where r.deleted_at is null`;
    const maps = await tx<Row[]>`select m.resource_id as id, r.title, m.map_type, m.snapshot, m.updated_at from maps m join resources r on r.id = m.resource_id where r.deleted_at is null`;
    const credits = await tx<Row[]>`
      select c.resource_id, r.title, app.display_name(c.user_id) as contributor, c.credit_role, c.note, c.recorded_at
        from contribution_credits c join resources r on r.id = c.resource_id where r.deleted_at is null order by r.title`;
    const links = await tx<Row[]>`select * from resource_links`;
    await audit(tx, 'workspace.exported', { security: true, new: { resources: resources.length, files: opts.files ? files.filter((f) => f.isCurrent).length : 0, withFiles: opts.files } });
    return { resources, groups, members, documents, docVersions, files, tasks, meetings, decisions, deliverables, milestones, grantPeriods, messages, comments, pages, databases, maps, credits, links };
  });

  const pass = new PassThrough();
  const zip = new ZipArchive({ zlib: { level: 6 } });
  zip.on('warning', (e) => console.warn('[export]', e.message));
  zip.on('error', (e) => pass.destroy(e));
  zip.pipe(pass);
  const at = new Date().toISOString();
  const add = (name: string, body: string | Buffer) => zip.append(body, { name });

  add('README.md', readme(user.name, at, data, opts.files));
  add('manifest.json', j({
    format: 'systohm-connect-workspace-export', formatVersion: 1, generatedAt: at, generatedBy: user.name,
    scope: 'Everything the generating account could read at the time of export (row-level security applies).',
    counts: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, (v as unknown[]).length])),
  }));
  add('resources.json', j(data.resources));
  add('resources.csv', toCsv(data.resources.map(({ metadata: _m, ...r }) => r)));
  add('groups.json', j(data.groups));
  add('members.csv', toCsv(data.members));
  add('tasks.csv', toCsv(data.tasks.map(({ checklist: _c, ...t }) => t)));
  add('tasks.json', j(data.tasks));
  add('work-plan/grant-periods.json', j(data.grantPeriods));
  add('work-plan/deliverables.csv', toCsv(data.deliverables));
  add('work-plan/milestones.csv', toCsv(data.milestones));
  add('links.json', j(data.links));
  add('contributions.csv', toCsv(data.credits));
  add('comments.json', j(data.comments));

  // Meeting and decision archives: machine-readable plus a readable register.
  add('meetings/meetings.json', j(data.meetings));
  for (const m of data.meetings) add(`meetings/${String(m.startsAt ? new Date(m.startsAt as string).toISOString().slice(0, 10) : 'undated')}-${slug(String(m.title))}-${String(m.id).slice(0, 8)}.md`, meetingMd(m));
  add('decisions/decisions.json', j(data.decisions));
  add('decisions/decision-register.md', decisionsMd(data.decisions));

  // Documents: current text as Markdown and HTML, every saved version as Markdown.
  const versions = new Map<string, Row[]>();
  for (const v of data.docVersions) versions.set(String(v.resourceId), [...(versions.get(String(v.resourceId)) ?? []), v]);
  for (const d of data.documents) {
    const dir = `documents/${slug(String(d.title))}-${String(d.id).slice(0, 8)}`;
    add(`${dir}/document.md`, `# ${d.title}\n\n${d.contentJson ? jsonToMarkdown(d.contentJson) : ''}\n`);
    add(`${dir}/document.html`, `<!doctype html><meta charset="utf-8"><title>${esc(String(d.title))}</title><h1>${esc(String(d.title))}</h1>\n${d.contentJson ? jsonToHtml(d.contentJson) : ''}\n`);
    const vs = versions.get(String(d.id)) ?? [];
    add(`${dir}/metadata.json`, j({ ...d, contentJson: undefined, versions: vs.map(({ contentJson: _c, ...v }) => v) }));
    for (const v of vs) if (v.contentJson) add(`${dir}/versions/v${v.versionNumber}.md`, `# ${d.title} — version ${v.versionNumber}${v.name ? ` (${v.name})` : ''}\n\n${jsonToMarkdown(v.contentJson)}\n`);
  }

  // Repository: file metadata (all versions, with SHA-256 checksums) and, optionally, the current file of each item.
  add('repository/files.csv', toCsv(data.files.map(({ storageKey: _k, ...f }) => f)));
  if (opts.files) {
    for (const f of data.files.filter((x) => x.isCurrent)) {
      const key = String(f.storageKey);
      const name = `repository/files/${String(f.resourceId).slice(0, 8)}-${String(f.filename).replace(/[^\p{L}\p{N}._ -]+/gu, '_').slice(0, 120)}`;
      zip.append(Readable.from((async function* () { yield await getObject(key); })()), { name });
    }
  }

  for (const p of data.pages) add(`pages/${slug(String(p.title))}-${String(p.id).slice(0, 8)}.json`, j(p));
  for (const d of data.databases) {
    const base = `databases/${slug(String(d.title))}-${String(d.id).slice(0, 8)}`;
    add(`${base}.json`, j(d));
    const fields = (d.fields as { id: string; name: string }[]) ?? [];
    const recs = (d.records as { id: string; values: Record<string, unknown> }[]) ?? [];
    add(`${base}.csv`, toCsv(recs.map((r) => Object.fromEntries([['id', r.id], ...fields.map((f) => [f.name, r.values?.[f.id]])]))));
  }
  for (const m of data.maps) {
    const base = `systems-maps/${slug(String(m.title))}-${String(m.id).slice(0, 8)}`;
    add(`${base}.json`, j(m));
    if (m.snapshot) add(`${base}.svg`, mapToSvg(m.snapshot as MapSnapshot, { title: String(m.title) }));
  }
  const byChannel = new Map<string, Row[]>();
  for (const msg of data.messages) byChannel.set(String(msg.channel), [...(byChannel.get(String(msg.channel)) ?? []), msg]);
  for (const [ch, msgs] of byChannel) add(`messages/${slug(ch)}.json`, j(msgs));

  void zip.finalize();
  return { stream: Readable.toWeb(pass) as ReadableStream, filename: `systohm-workspace-${at.slice(0, 10)}.zip` };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const day = (v: unknown) => (v ? new Date(v as string).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '—');

function meetingMd(m: Row) {
  const agenda = (m.agenda as { position: number; title: string; notes: string | null; outcome: string | null }[] | null) ?? [];
  const people = (m.participants as { name: string; rsvp: string; attended: boolean | null; role: string }[] | null) ?? [];
  return [`# ${m.title}`, '', `- When: ${day(m.startsAt)}${m.endsAt ? ` – ${day(m.endsAt)}` : ''} (${m.timezone})`, `- Type: ${m.meetingType} · Status: ${m.meetingStatus}`,
    m.groupCode ? `- Group: ${m.groupCode}` : '', m.location ? `- Location: ${m.location}` : '', m.minutesDocId ? `- Minutes document: ${m.minutesDocId}` : '', `- Identifier: ${m.id}`, '',
    '## Agenda', '', ...(agenda.length ? agenda.map((a, i) => `${i + 1}. ${a.title}${a.notes ? `\n   ${a.notes}` : ''}${a.outcome ? `\n   Outcome: ${a.outcome}` : ''}`) : ['No agenda recorded.']), '',
    '## Participants', '', ...(people.length ? people.map((p) => `- ${p.name} (${p.role}; ${p.rsvp}${p.attended === true ? '; attended' : p.attended === false ? '; did not attend' : ''})`) : ['None recorded.']), '',
  ].filter((l) => l !== '').join('\n').replace(/\n(#+ )/g, '\n\n$1').replace(/^(# .*)\n/, '$1\n\n').replace(/(## .*)\n/g, '$1\n\n') + '\n';
}

function decisionsMd(ds: Row[]) {
  return ['# Decision register', '', `Exported ${new Date().toISOString().slice(0, 10)}. Only decisions recorded in SystOHm Connect are listed; official COST records remain authoritative.`, '',
    ...ds.map((d) => [`## ${d.title}`, '', `- Status: ${d.decisionStatus} · Type: ${d.decisionType}${d.decidedOn ? ` · Decided on ${d.decidedOn}` : ''}${d.groupCode ? ` · ${d.groupCode}` : ''}`,
      `- Identifier: ${d.id}`, '', String(d.decisionBody ?? ''), d.rationale ? `\n**Rationale.** ${d.rationale}` : '', d.outcome ? `\n**Outcome.** ${d.outcome}` : '', ''].join('\n')),
  ].join('\n');
}

function readme(by: string, at: string, d: Record<string, Row[]>, withFiles: boolean) {
  return `# SystOHm Connect — workspace export

Generated ${at} by ${by}.

This archive contains everything the generating account could read at the time of export.
Access rules (row-level security) were applied while it was produced; items the account could
not open are not included. Items in the bin are not included.

All formats are open and documented. Every record keeps its internal identifier (a UUID), which
is used consistently across files, so links between records can still be followed.

| Path | Contents | Format |
| --- | --- | --- |
| manifest.json | Counts and export metadata | JSON |
| resources.json / .csv | Every item: kind, title, group, visibility, status, tags, DOI, licence, dates (${d.resources.length}) | JSON, CSV |
| groups.json, members.csv | Working Groups and member directory (public profile fields only) | JSON, CSV |
| documents/ | Each document as Markdown and HTML, metadata and saved versions (${d.documents.length}) | Markdown, HTML, JSON |
| repository/files.csv | All file versions with size and SHA-256 checksum (${d.files.length}) | CSV |
| repository/files/ | ${withFiles ? 'The current version of every file' : 'Not included in this export (metadata only)'} | Original formats |
| meetings/ | Meeting archive with agendas and participants (${d.meetings.length}) | Markdown, JSON |
| decisions/ | Decision register (${d.decisions.length}) | Markdown, JSON |
| tasks.csv / .json, work-plan/ | Tasks, deliverables, milestones and grant periods | CSV, JSON |
| messages/ | Channel and thread messages, one file per channel | JSON |
| comments.json | Comments and review notes | JSON |
| pages/, databases/ | Page layouts; database schemas and records | JSON, CSV |
| systems-maps/ | Systems maps as structured data and as drawings | JSON, SVG |
| contributions.csv | Recorded contributions (CRediT roles where given) | CSV |

CSV files are UTF-8 with a byte-order mark so that spreadsheet programs open them correctly.
Cells that begin with = + - or @ are prefixed with an apostrophe to prevent formula execution.

Formatting limitations: Markdown cannot represent every rich-text feature (for example, merged
table cells or text colour); the HTML version keeps more of the original formatting.
`;
}
