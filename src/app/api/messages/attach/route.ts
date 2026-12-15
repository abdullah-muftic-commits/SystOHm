import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser, rateLimit } from '@/lib/auth';
import { asUser, sys, type Tx } from '@/lib/db';
import { createResource, type Visibility } from '@/lib/resources';
import { validateUpload, storeBlob, insertVersion } from '@/lib/files';
import { audit } from '@/lib/events';
import { UserError } from '@/lib/action';

/**
 * Upload a file attached to a message. The file inherits the channel's audience (same owner group,
 * visibility and shared groups; for direct messages the participants' grants apply through the parent
 * channel), so it is never visible to anyone who cannot read the conversation.
 * The person must be allowed to post in the channel; this is checked as the user before the
 * privileged insert, which is needed because channel posters (e.g. Action-wide channels) may not
 * otherwise be allowed to create Action-wide files.
 */
export async function POST(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  if (!(await rateLimit(`upload:${u.id}`, 300, 3600))) return NextResponse.json({ error: 'Too many uploads in the last hour.' }, { status: 429 });
  const fd = await req.formData();
  const channelId = String(fd.get('channel_id') ?? '');
  const f = fd.get('file');
  if (!(f instanceof File) || !/^[0-9a-f-]{36}$/i.test(channelId)) return NextResponse.json({ error: 'No file received.' }, { status: 400 });
  try {
    await validateUpload(f.name, f.size);
    const ch = await asUser(u.id, async (tx) => {
      const [c] = await tx<{ ok: boolean; ownerGroupId: string | null; visibility: Visibility; archived: boolean }[]>`
        select app.can_comment(r.id) as ok, r.owner_group_id, r.visibility::text as visibility, r.archived_at is not null as archived
          from resources r join channels c on c.resource_id = r.id where r.id = ${channelId}`;
      if (!c?.ok || c.archived) throw new UserError('You cannot post files in this conversation.');
      const shared = await tx<{ groupId: string }[]>`select group_id from resource_groups where resource_id = ${channelId}`;
      return { ...c, shared };
    });
    const buf = Buffer.from(await f.arrayBuffer());
    const result = await sys.begin(async (t) => {
      const tx = t as unknown as Tx;
      await tx`select set_config('app.user_id', ${u.id}, true)`;
      const rid = await createResource(tx, u.id, {
        kind: 'file', title: f.name, ownerGroupId: ch.ownerGroupId, parentId: channelId, visibility: ch.visibility, memberLevel: 'view', actionLevel: 'view',
        sharedGroups: ch.shared.map((s) => ({ groupId: s.groupId, level: 'view' as const })), category: 'Message attachment',
      });
      const v = await storeBlob(rid, buf, f.name);
      await insertVersion(tx, rid, v, f.name, u.id, null);
      await tx`insert into files(resource_id, current_version_id) values (${rid}, ${v.versionId})`;
      if (v.text) await tx`update resources set search_text = ${v.text} where id = ${rid}`;
      await audit(tx, 'file.uploaded', { resourceId: rid, groupId: ch.ownerGroupId, versionId: v.versionId, new: { filename: f.name, size: v.size, sha256: v.sha, scan: v.scan, attachedTo: channelId } });
      return { id: rid, title: f.name, mime: v.mime, size: v.size };
    });
    return NextResponse.json(result);
  } catch (e) {
    const msg = e instanceof UserError ? e.message : 'The upload failed. Please try again.';
    if (!(e instanceof UserError)) console.error(e);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
