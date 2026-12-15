'use server';
import { revalidatePath } from 'next/cache';
import { requireMember, requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run, str, optStr, UserError } from '@/lib/action';
import { createResource, requireLevel, type Visibility } from '@/lib/resources';
import { audit, activity, broadcast } from '@/lib/events';

export async function createFolder(fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const groupId = optStr(fd, 'group_id');
    const parentId = optStr(fd, 'parent_id');
    const visibility = (optStr(fd, 'visibility') ?? (groupId ? 'group' : 'private')) as Visibility;
    const id = await asUser(u.id, async (tx) => {
      const [ok] = await tx<{ v: boolean }[]>`select app.can_create(${groupId}::uuid, ${visibility}::visibility, 'folder'::resource_kind, ${parentId}::uuid) as v`;
      if (!ok?.v) throw new UserError('You cannot create a folder here.');
      const id = await createResource(tx, u.id, { kind: 'folder', title: str(fd, 'title'), description: optStr(fd, 'description'), ownerGroupId: groupId, parentId, visibility });
      await audit(tx, 'folder.created', { resourceId: id, groupId, new: { title: str(fd, 'title'), parentId } });
      await activity(tx, 'created', id, groupId, `created the folder “${str(fd, 'title')}”`);
      await broadcast(tx, { t: 'repo' });
      return id;
    });
    revalidatePath('/repository');
    return { id };
  }, 'Folder created');
}

/** Moves an item into a folder (or to the top level). Requires manage rights on the item and the right to add to the target. */
export async function moveToFolder(id: string, folderId: string | null) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 4);
      if (folderId) {
        if (folderId === id) throw new UserError('A folder cannot be moved into itself.');
        const f = await requireLevel(tx, folderId, 3, 'folder');
        const [loop] = await tx<{ v: boolean }[]>`
          with recursive up(id, parent_id) as (select id, parent_id from resources where id = ${folderId} union all select r.id, r.parent_id from resources r join up on r.id = up.parent_id)
          select exists (select 1 from up where id = ${id}) as v`;
        if (loop?.v) throw new UserError('A folder cannot be moved into one of its own sub-folders.');
        void f;
      }
      await tx`update resources set parent_id = ${folderId}, updated_by = ${u.id} where id = ${id}`;
      await audit(tx, 'resource.moved', { resourceId: id, old: { parentId: r.parentId }, new: { parentId: folderId } });
      await broadcast(tx, { t: 'repo' });
    });
    revalidatePath('/repository');
  }, 'Moved');
}

export async function setDownloadAllowed(id: string, allowed: boolean) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 4, 'file');
      await tx`update files set allow_download = ${allowed} where resource_id = ${id}`;
      await audit(tx, 'file.download_permission', { resourceId: id, new: { allowDownload: allowed } });
    });
  }, allowed ? 'Everyone with access can download this file' : 'Only editors can download; others can preview');
}

export async function restoreFileVersion(id: string, versionId: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'file');
      const [v] = await tx<{ id: string; storageKey: string; filename: string; mimeType: string; sizeBytes: string; sha256: string; scanStatus: string; extractedText: string | null; versionNumber: number }[]>`
        select id, storage_key, filename, mime_type, size_bytes::text, sha256, scan_status, extracted_text, version_number from file_versions where id = ${versionId} and resource_id = ${id}`;
      if (!v) throw new UserError('Version not found.');
      const [{ n }] = await tx<{ n: number }[]>`select max(version_number)::int as n from file_versions where resource_id = ${id}`;
      const nid = crypto.randomUUID();
      // The blob is shared (same storage key); versions are immutable so this is safe.
      await tx`insert into file_versions(id, resource_id, version_number, storage_key, filename, mime_type, size_bytes, sha256, scan_status, extracted_text, change_note, uploaded_by)
               values (${nid}, ${id}, ${n + 1}, ${v.storageKey}, ${v.filename}, ${v.mimeType}, ${v.sizeBytes}, ${v.sha256}, ${v.scanStatus}, ${v.extractedText}, ${`Restored version ${v.versionNumber}`}, ${u.id})`;
      await tx`update files set current_version_id = ${nid} where resource_id = ${id}`;
      await tx`update resources set updated_by = ${u.id} where id = ${id}`;
      await audit(tx, 'file.version_restored', { resourceId: id, versionId: nid, new: { restoredFrom: v.versionNumber } });
      await activity(tx, 'edited', id, r.ownerGroupId, `restored version ${v.versionNumber} of “${r.title}”`);
    });
  }, 'Version restored');
}
