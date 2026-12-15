import { ZipArchive } from 'archiver';
import { PassThrough, Readable } from 'node:stream';
import { can, getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { audit } from '@/lib/events';
import { depositFiles, zenodoMetadata, type DepositMetadata } from '@/lib/zenodo';

export const dynamic = 'force-dynamic';

/** A ready-to-upload deposit package: the files plus Zenodo-format metadata, for manual upload when Zenodo is not connected. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await getCurrentUser();
  if (!u) return new Response('Unauthorized', { status: 401 });
  if (!can(u, 'outputs.deposit')) return new Response('Forbidden', { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response('Not found', { status: 404 });
  const out = await asUser(u.id, async (tx) => {
    const [d] = await tx<{ resourceId: string; metadata: DepositMetadata; status: string }[]>`select resource_id, metadata, status from deposits where id = ${id}`;
    if (!d || d.status === 'withdrawn') return null;
    const files = await depositFiles(tx, d.resourceId);
    await audit(tx, 'output.deposit_package_downloaded', { resourceId: d.resourceId, new: { depositId: id, files: files.map((f) => f.name) } });
    return { meta: d.metadata, files };
  });
  if (!out) return new Response('Not found', { status: 404 });
  const pass = new PassThrough();
  const zip = new ZipArchive({ zlib: { level: 6 } });
  zip.pipe(pass);
  zip.append(JSON.stringify({ metadata: zenodoMetadata(out.meta) }, null, 2), { name: 'zenodo-metadata.json' });
  zip.append(`Zenodo deposit package — ${out.meta.title}

1. Sign in to Zenodo with the Action's account and choose "New upload".
2. Upload the files in the files/ folder.
3. Copy the metadata from zenodo-metadata.json (title, authors in this order, abstract, licence, keywords, notes).
   It uses Zenodo's API format, so it can also be sent unchanged with the Zenodo REST API.
4. Review everything, then publish on Zenodo.
5. Record the DOI Zenodo assigns in SystOHm Connect (Public outputs → Record DOI).

Authors (${out.meta.creators.length}):
${out.meta.creators.map((c, i) => `${i + 1}. ${c.name}${c.affiliation ? ` — ${c.affiliation}` : ''}${c.orcid ? ` — ORCID ${c.orcid}` : ''}`).join('\n')}
`, { name: 'README.txt' });
  for (const f of out.files) zip.append(f.data, { name: `files/${f.name}` });
  void zip.finalize();
  const name = out.meta.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'deposit';
  return new Response(Readable.toWeb(pass) as ReadableStream, {
    headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="zenodo-${name}.zip"`, 'cache-control': 'no-store' },
  });
}
