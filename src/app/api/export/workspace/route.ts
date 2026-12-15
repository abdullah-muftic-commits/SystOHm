import { type NextRequest } from 'next/server';
import { can, getCurrentUser } from '@/lib/auth';
import { workspaceExport } from '@/lib/workspace-export';

export const dynamic = 'force-dynamic';
export const maxDuration = 600;

/**
 * Complete workspace export (ZIP). Restricted to people who can configure the platform; the contents are
 * further limited by the requester's own access rights. Each export is written to the security audit log.
 * `?files=0` produces a metadata-only archive.
 */
export async function GET(req: NextRequest) {
  const u = await getCurrentUser();
  if (!u) return new Response('Unauthorized', { status: 401 });
  if (!can(u, 'platform.configure')) return new Response('Forbidden', { status: 403 });
  const { stream, filename } = await workspaceExport(u, { files: req.nextUrl.searchParams.get('files') !== '0' });
  return new Response(stream, { headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${filename}"`, 'cache-control': 'no-store' } });
}
