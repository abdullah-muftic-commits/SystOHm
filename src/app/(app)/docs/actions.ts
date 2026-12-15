'use server';
import { redirect } from 'next/navigation';
import { requireUser, requireMember } from '@/lib/auth';
import { mayApprove } from '@/lib/docs';
import { asUser, sys } from '@/lib/db';
import { run, str, optStr, UserError } from '@/lib/action';
import { createResource, requireLevel } from '@/lib/resources';
import { audit, activity, notify, broadcast } from '@/lib/events';
import { jsonToText, wordCount, listSuggestions } from '@/lib/editor/extensions';
import { markdownToJson, htmlToJson, docxToJson } from '@/lib/editor/convert';
import { getSettings } from '@/lib/settings';
import type { Tx } from '@/lib/db';
import type { CurrentUser } from '@/lib/auth';

const EMPTY = { type: 'doc', content: [{ type: 'paragraph' }] };

async function insertDocument(tx: Tx, u: CurrentUser, fd: FormData, content: unknown, versionKind: 'initial' | 'import', templateKey: string | null) {
  const groupId = optStr(fd, 'group_id');
  const visibility = (optStr(fd, 'visibility') ?? (groupId ? 'group' : 'private')) as 'private' | 'group' | 'action' | 'project';
  if (groupId) {
    const [ok] = await tx<{ v: boolean }[]>`select app.can_create(${groupId}::uuid, ${visibility}::visibility, 'document'::resource_kind, null::uuid) as v`;
    if (!ok?.v) throw new UserError('You cannot create documents in this group.');
  }
  const text = jsonToText(content);
  const id = await createResource(tx, u.id, {
    kind: 'document', title: str(fd, 'title') || 'Untitled document', description: optStr(fd, 'description'), ownerGroupId: groupId,
    projectId: optStr(fd, 'project_id'), parentId: optStr(fd, 'folder_id'), visibility, category: optStr(fd, 'category'), searchText: text,
  });
  await tx`insert into documents(resource_id, content_json, template_key, word_count, last_edited_by, last_edited_at)
           values (${id}, ${tx.json(content as never)}, ${templateKey}, ${wordCount(text)}, ${u.id}, now())`;
  const vid = crypto.randomUUID();
  await tx`insert into document_versions(id, resource_id, version_number, name, kind, content_json, created_by)
           values (${vid}, ${id}, 1, ${versionKind === 'import' ? 'Imported' : 'Created'}, ${versionKind}, ${tx.json(content as never)}, ${u.id})`;
  await tx`insert into document_contributors(resource_id, user_id) values (${id}, ${u.id}) on conflict do nothing`;
  await audit(tx, versionKind === 'import' ? 'document.imported' : 'document.created', { resourceId: id, groupId, new: { title: str(fd, 'title'), templateKey, visibility }, versionId: vid });
  await activity(tx, 'created', id, groupId, `created the document “${str(fd, 'title') || 'Untitled document'}”`);
  return id;
}

export async function createDocument(fd: FormData) {
  const u = await requireMember();
  const templateKey = optStr(fd, 'template');
  const id = await asUser(u.id, async (tx) => {
    let content: unknown = EMPTY;
    if (templateKey) {
      const [t] = await tx<{ content: unknown }[]>`select content from templates where key = ${templateKey} and kind = 'document' and archived_at is null`;
      if (t) content = t.content;
    }
    return insertDocument(tx, u, fd, content, 'initial', templateKey);
  });
  redirect(`/docs/${id}`);
}

const MAX_IMPORT = 15 * 1024 * 1024;
export async function importDocument(fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const file = fd.get('file');
    if (!(file instanceof File) || file.size === 0) throw new UserError('Choose a file to import.');
    if (file.size > MAX_IMPORT) throw new UserError('Files larger than 15 MB cannot be imported as editable documents. Upload them to the repository instead.');
    const name = file.name.toLowerCase();
    const buf = Buffer.from(await file.arrayBuffer());
    let doc: unknown; let warnings: string[] = [];
    if (name.endsWith('.docx')) ({ doc, warnings } = await docxToJson(buf));
    else if (name.endsWith('.md') || name.endsWith('.markdown') || name.endsWith('.txt')) doc = await markdownToJson(buf.toString('utf8'));
    else if (name.endsWith('.html') || name.endsWith('.htm')) { doc = htmlToJson(buf.toString('utf8')); warnings = ['Styles, scripts and embedded media in the HTML file are not imported.']; }
    else throw new UserError('Supported import formats: Word (.docx), Markdown (.md), HTML (.html) and plain text (.txt). PDF files cannot be converted into editable documents — upload them to the repository instead.');
    if (!fd.get('title')) fd.set('title', file.name.replace(/\.[^.]+$/, ''));
    const id = await asUser(u.id, (tx) => insertDocument(tx, u, fd, doc, 'import', null));
    return { id, warnings };
  });
}

export async function saveNamedVersion(id: string, name: string) {
  return run(async () => {
    const u = await requireUser();
    if (!name.trim()) throw new UserError('Give the version a name, for example “Sent to WG2 for comments”.');
    return asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'document');
      const [d] = await tx<{ contentJson: unknown; ydocState: Buffer | null }[]>`select content_json, ydoc_state from documents where resource_id = ${id}`;
      const [{ n }] = await tx<{ n: number }[]>`select coalesce(max(version_number), 0)::int as n from document_versions where resource_id = ${id}`;
      const vid = crypto.randomUUID();
      await tx`insert into document_versions(id, resource_id, version_number, name, kind, content_json, ydoc_state, created_by)
               values (${vid}, ${id}, ${n + 1}, ${name.trim().slice(0, 200)}, 'named', ${tx.json(d.contentJson as never)}, ${d.ydocState}, ${u.id})`;
      await audit(tx, 'document.version_named', { resourceId: id, versionId: vid, new: { name: name.trim(), number: n + 1 } });
      await activity(tx, 'edited', id, r.ownerGroupId, `saved version “${name.trim()}” of “${r.title}”`);
      return { versionId: vid };
    });
  }, 'Version saved');
}

/**
 * Restoring replaces the live content with an earlier version. The current content is first saved as a
 * version, so a restore can itself be undone. Live editors are disconnected and reload the restored text.
 */
export async function restoreVersion(id: string, versionId: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'document');
      const [v] = await tx<{ contentJson: unknown; versionNumber: number; name: string | null }[]>`select content_json, version_number, name from document_versions where id = ${versionId} and resource_id = ${id}`;
      if (!v) throw new UserError('Version not found.');
      const [d] = await tx<{ contentJson: unknown; ydocState: Buffer | null }[]>`select content_json, ydoc_state from documents where resource_id = ${id}`;
      const [{ n }] = await tx<{ n: number }[]>`select coalesce(max(version_number), 0)::int as n from document_versions where resource_id = ${id}`;
      await tx`insert into document_versions(resource_id, version_number, name, kind, content_json, ydoc_state, created_by)
               values (${id}, ${n + 1}, 'Before restore', 'auto', ${tx.json(d.contentJson as never)}, ${d.ydocState}, ${u.id})`;
      const vid = crypto.randomUUID();
      await tx`insert into document_versions(id, resource_id, version_number, name, kind, content_json, restored_from, created_by)
               values (${vid}, ${id}, ${n + 2}, ${`Restored version ${v.versionNumber}${v.name ? ` (${v.name})` : ''}`}, 'restore', ${tx.json(v.contentJson as never)}, ${versionId}, ${u.id})`;
      const text = jsonToText(v.contentJson);
      // Clearing the Yjs state makes the collaboration server rebuild the shared document from the restored JSON.
      await tx`update documents set content_json = ${tx.json(v.contentJson as never)}, ydoc_state = null, collab_epoch = collab_epoch + 1, word_count = ${wordCount(text)}, last_edited_by = ${u.id}, last_edited_at = now() where resource_id = ${id}`;
      await tx`update resources set search_text = ${text}, updated_by = ${u.id} where id = ${id}`;
      await audit(tx, 'document.version_restored', { resourceId: id, versionId: vid, old: { version: n }, new: { restoredFrom: v.versionNumber } });
      await activity(tx, 'edited', id, r.ownerGroupId, `restored version ${v.versionNumber} of “${r.title}”`);
      await broadcast(tx, { t: 'restore', r: id });
    });
  }, 'Version restored. Everyone editing will see the restored text.');
}

export async function requestReview(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'document');
      const reviewers = fd.getAll('reviewers').map(String).filter(Boolean);
      const note = optStr(fd, 'note');
      await tx`update documents set review_requested_at = now(), review_requested_by = ${u.id} where resource_id = ${id}`;
      await tx`update resources set status = 'under_review' where id = ${id}`;
      for (const rv of reviewers) {
        await tx`insert into resource_grants(resource_id, user_id, level, granted_by) values (${id}, ${rv}, 'comment', ${u.id}) on conflict (resource_id, user_id) do nothing`;
      }
      await audit(tx, 'document.review_requested', { resourceId: id, new: { reviewers, note } });
      await activity(tx, 'review_requested', id, r.ownerGroupId, `requested a review of “${r.title}”`);
      await notify(tx, reviewers, { type: 'review_request', title: `${u.name} asked you to review “${r.title}”`, body: note, resourceId: id, link: `/docs/${id}` });
      await broadcast(tx, { t: 'doc', r: id });
    });
  }, 'Review requested');
}

/** Formal approval: records an approval version, marks the document approved and locks it against editing. */
export async function approveDocument(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const settings = await getSettings();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 1, 'document');
      if (!(await mayApprove(tx, u, id))) throw new UserError('Only the group’s leaders or people given approval rights can approve this document.');
      const [d] = await tx<{ contentJson: unknown; reviewRequestedAt: Date | null }[]>`select content_json, review_requested_at from documents where resource_id = ${id}`;
      if (settings.approval_workflow.requireReviewBeforeApproval && !d.reviewRequestedAt && r.status !== 'under_review')
        throw new UserError('This workspace requires a review before approval. Request a review first.');
      if (listSuggestions(d.contentJson).length) throw new UserError('Accept or reject all suggested changes before approving.');
      const note = optStr(fd, 'note');
      const [{ n }] = await tx<{ n: number }[]>`select coalesce(max(version_number), 0)::int as n from document_versions where resource_id = ${id}`;
      const vid = crypto.randomUUID();
      await tx`insert into document_versions(id, resource_id, version_number, name, kind, content_json, created_by)
               values (${vid}, ${id}, ${n + 1}, ${`Approved${note ? ` — ${note.slice(0, 120)}` : ''}`}, 'approval', ${tx.json(d.contentJson as never)}, ${u.id})`;
      await audit(tx, 'document.approved', { resourceId: id, groupId: r.ownerGroupId, versionId: vid, old: { status: r.status, locked: r.locked }, new: { status: 'approved', locked: true, note } });
      await activity(tx, 'approved', id, r.ownerGroupId, `approved “${r.title}” (version ${n + 1})`);
      const people = await tx<{ id: string }[]>`select user_id as id from document_contributors where resource_id = ${id} union select created_by from resources where id = ${id}`;
      await notify(tx, people.map((p) => p.id).filter((x) => x !== u.id), { type: 'approval', title: `“${r.title}” was approved by ${u.name}`, resourceId: id, link: `/docs/${id}` });
    });
    // Status/lock changes are guarded to managers in the database; approvers may hold approval rights without
    // manage level, so this single, already-authorised and audited update runs with system privileges.
    await sys`update documents set approved_version_id = (select id from document_versions where resource_id = ${id} and kind = 'approval' order by version_number desc limit 1), review_requested_at = null where resource_id = ${id}`;
    await sys`update resources set status = 'approved', locked = true, updated_at = now(), updated_by = ${u.id} where id = ${id}`;
    await sys`select pg_notify('sc_events', ${JSON.stringify({ t: 'lock', r: id })})`;
  }, 'Document approved and locked');
}

export async function unlockDocument(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const reason = str(fd, 'reason');
    if (!reason) throw new UserError('Explain why the approved document is being reopened.');
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 1, 'document');
      if (!(await mayApprove(tx, u, id)) && r.level < 4) throw new UserError('Only approvers or managers can unlock an approved document.');
      await audit(tx, 'document.unlocked', { resourceId: id, groupId: r.ownerGroupId, old: { status: r.status, locked: true }, new: { status: 'working', locked: false, reason } });
      await activity(tx, 'edited', id, r.ownerGroupId, `reopened “${r.title}” for editing — ${reason}`);
    });
    await sys`update resources set status = 'working', locked = false, updated_at = now(), updated_by = ${u.id} where id = ${id}`;
    await sys`select pg_notify('sc_events', ${JSON.stringify({ t: 'lock', r: id })})`;
  }, 'Document reopened for editing. The approved version is kept in the history.');
}
