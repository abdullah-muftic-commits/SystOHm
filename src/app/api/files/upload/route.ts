import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser, rateLimit } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { createResource, requireLevel, type Visibility } from '@/lib/resources';
import { validateUpload, storeBlob, insertVersion } from '@/lib/files';
import { audit, activity, broadcast, notify } from '@/lib/events';
import { UserError } from '@/lib/action';

/**
 * Upload one or more files (multipart field `files`), or a new version of an existing file (`replace_id`).
 * Each file is size/type checked, malware-scanned when a scanner is configured, hashed and indexed for search.
 */
export async function POST(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  if (!(await rateLimit(`upload:${u.id}`, 300, 3600))) return NextResponse.json({ error: 'Too many uploads in the last hour. Please wait a little.' }, { status: 429 });
  const fd = await req.formData();
  const files = fd.getAll('files').filter((f): f is File => f instanceof File && f.size >= 0 && !!f.name);
  if (!files.length) return NextResponse.json({ error: 'No files received.' }, { status: 400 });
  const s = (k: string) => { const v = fd.get(k); return typeof v === 'string' && v.trim() ? v.trim() : null; };
  const replaceId = s('replace_id');
  const results: { name: string; id?: string; error?: string; scan?: string }[] = [];
  for (const f of files) {
    try {
      await validateUpload(f.name, f.size);
      const buf = Buffer.from(await f.arrayBuffer());
      const id = await asUser(u.id, async (tx) => {
        if (replaceId) {
          const r = await requireLevel(tx, replaceId, 3, 'file');
          const v = await storeBlob(r.id, buf, f.name);
          const n = await insertVersion(tx, r.id, v, f.name, u.id, s('change_note'));
          await tx`update files set current_version_id = ${v.versionId} where resource_id = ${r.id}`;
          await tx`update resources set search_text = ${[r.description, v.text].filter(Boolean).join('\n') || null}, updated_by = ${u.id} where id = ${r.id}`;
          await audit(tx, 'file.version_uploaded', { resourceId: r.id, versionId: v.versionId, new: { version: n, filename: f.name, size: v.size, sha256: v.sha, scan: v.scan } });
          await activity(tx, 'uploaded', r.id, r.ownerGroupId, `uploaded version ${n} of “${r.title}”`);
          const followers = await tx<{ userId: string }[]>`select user_id from subscriptions where resource_id = ${r.id} and user_id <> ${u.id}`;
          await notify(tx, followers.map((x) => x.userId), { type: 'system', title: `New version of “${r.title}”`, resourceId: r.id, link: `/files/${r.id}`, groupKey: `file:${r.id}` });
          return r.id;
        }
        const groupId = s('group_id');
        const parentId = s('folder_id');
        const visibility = (s('visibility') ?? (groupId ? 'group' : 'private')) as Visibility;
        const [ok] = await tx<{ v: boolean }[]>`select app.can_create(${groupId}::uuid, ${visibility}::visibility, 'file'::resource_kind, ${parentId}::uuid) as v`;
        if (!ok?.v) throw new UserError('You cannot add files here.');
        const rid = await createResource(tx, u.id, {
          kind: 'file', title: f.name, description: s('description'), ownerGroupId: groupId, parentId, projectId: s('project_id'), visibility,
          category: s('category'), tags: (s('tags') ?? '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 30),
          dataClassification: s('data_classification') ?? 'internal', status: 'working',
        });
        const v = await storeBlob(rid, buf, f.name);
        await insertVersion(tx, rid, v, f.name, u.id, null);
        await tx`insert into files(resource_id, current_version_id) values (${rid}, ${v.versionId})`;
        if (v.text || s('description')) await tx`update resources set search_text = ${[s('description'), v.text].filter(Boolean).join('\n')} where id = ${rid}`;
        await audit(tx, 'file.uploaded', { resourceId: rid, groupId, versionId: v.versionId, new: { filename: f.name, size: v.size, sha256: v.sha, scan: v.scan, visibility } });
        await activity(tx, 'uploaded', rid, groupId, `uploaded “${f.name}”`);
        return rid;
      });
      results.push({ name: f.name, id });
    } catch (e) {
      const msg = e instanceof UserError ? e.message : (e as { code?: string }).code === '42501' ? 'You do not have permission to add files here.' : 'The upload failed. Please try again.';
      if (!(e instanceof UserError)) console.error('[upload]', e);
      results.push({ name: f.name, error: msg });
    }
  }
  if (results.some((r) => r.id)) await asUser(u.id, (tx) => broadcast(tx, { t: 'repo' }));
  const ok = results.filter((r) => r.id).length;
  return NextResponse.json({ results }, { status: ok ? 200 : 422 });
}
