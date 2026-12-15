import { redirectTo } from '@/lib/http';
import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource } from '@/lib/resources';
import { signedUrl } from '@/lib/storage';
import { isInlineSafe } from '@/lib/files';
import { audit } from '@/lib/events';

/** Permission-checked download: issues a short-lived signed URL (5 minutes) and records the download in the audit log. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await getCurrentUser();
  if (!u) return new NextResponse('Unauthorised', { status: 401 });
  const versionId = req.nextUrl.searchParams.get('v');
  const wantInline = req.nextUrl.searchParams.get('inline') === '1';
  const out = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'file');
    if (!r || r.deletedAt) return { status: 404 as const };
    const [f] = await tx<{ allowDownload: boolean }[]>`select allow_download from files where resource_id = ${id}`;
    const [v] = await tx<{ id: string; storageKey: string; filename: string; mimeType: string; scanStatus: string }[]>`
      select v.id, v.storage_key, v.filename, v.mime_type, v.scan_status from file_versions v
       where v.resource_id = ${id} and (${versionId}::uuid is null and v.id = (select current_version_id from files where resource_id = ${id}) or v.id = ${versionId}::uuid)`;
    if (!v) return { status: 404 as const };
    if (v.scanStatus === 'infected') return { status: 451 as const };
    const inline = wantInline && isInlineSafe(v.mimeType);
    if (!f.allowDownload && r.level < 3 && !inline) return { status: 403 as const };
    if (!inline) await audit(tx, 'file.downloaded', { resourceId: id, versionId: v.id });
    return { status: 200 as const, url: await signedUrl(v.storageKey, v.filename, v.mimeType, inline) };
  });
  if (out.status === 403) return new NextResponse('Downloading this file is restricted to its editors. You can still preview it.', { status: 403 });
  if (out.status === 451) return new NextResponse('This file was flagged by the malware scanner and cannot be downloaded.', { status: 451 });
  if (out.status !== 200) return new NextResponse('Not found', { status: 404 });
  return redirectTo(out.url, 302);
}
