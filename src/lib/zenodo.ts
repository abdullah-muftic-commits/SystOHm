import 'server-only';
import { z } from 'zod';
import type { Tx } from './db';
import { getObject } from './storage';
import { jsonToDocx, jsonToHtml } from './editor/convert';

/**
 * Zenodo deposits of approved outputs.
 *
 * The platform only ever creates a *draft* deposition on Zenodo (or a downloadable package). A person reviews
 * the draft on Zenodo and presses "Publish" there; the resulting DOI is then recorded back here.
 * Configure with ZENODO_TOKEN (a personal access token with deposit:write scope belonging to the Action's
 * account) and optionally ZENODO_URL (https://sandbox.zenodo.org for testing).
 */
export const zenodoBase = () => (process.env.ZENODO_URL || 'https://zenodo.org').replace(/\/$/, '');
export const zenodoConfigured = () => !!process.env.ZENODO_TOKEN;

export const LICENCES = [
  ['cc-by-4.0', 'Creative Commons Attribution 4.0'], ['cc-by-sa-4.0', 'Creative Commons Attribution-ShareAlike 4.0'],
  ['cc0-1.0', 'CC0 1.0 (public domain)'], ['cc-by-nc-4.0', 'Creative Commons Attribution-NonCommercial 4.0'], ['mit', 'MIT (software)'], ['apache-2.0', 'Apache 2.0 (software)'],
] as const;
export const UPLOAD_TYPES = [
  ['publication:report', 'Report'], ['publication:workingpaper', 'Working paper'], ['publication:deliverable', 'Project deliverable'],
  ['publication:article', 'Journal article (accepted manuscript)'], ['dataset', 'Dataset'], ['presentation', 'Presentation'],
  ['lesson', 'Training material'], ['software', 'Software'], ['other', 'Other'],
] as const;

export const ORCID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;
export const creatorSchema = z.object({
  name: z.string().trim().min(3, 'Give each author as “Family name, Given names”.').max(200).regex(/,/, 'Give each author as “Family name, Given names”.'),
  affiliation: z.string().trim().max(300).optional().or(z.literal('')),
  orcid: z.string().trim().regex(ORCID, 'ORCID iDs look like 0000-0002-1825-0097.').optional().or(z.literal('')),
});
export const depositSchema = z.object({
  title: z.string().trim().min(3).max(500),
  description: z.string().trim().min(20, 'Write a short abstract (at least 20 characters).').max(20000),
  uploadType: z.enum(UPLOAD_TYPES.map((u) => u[0]) as [string, ...string[]]),
  licence: z.enum(LICENCES.map((l) => l[0]) as [string, ...string[]]),
  publicationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  keywords: z.array(z.string().trim().min(1).max(100)).max(30),
  notes: z.string().trim().max(5000).optional().or(z.literal('')),
  creators: z.array(creatorSchema).min(1, 'Add at least one author.').max(200),
});
export type DepositMetadata = z.infer<typeof depositSchema>;

/** Zenodo's deposition metadata format (https://developers.zenodo.org/#representation). */
export function zenodoMetadata(m: DepositMetadata) {
  const [upload, pub] = m.uploadType.split(':');
  return {
    upload_type: upload, ...(pub ? { publication_type: pub === 'deliverable' ? 'deliverable' : pub } : {}),
    title: m.title, description: m.description.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join(''),
    creators: m.creators.map((c) => ({ name: c.name, ...(c.affiliation ? { affiliation: c.affiliation } : {}), ...(c.orcid ? { orcid: c.orcid } : {}) })),
    access_right: 'open', license: m.licence, publication_date: m.publicationDate,
    ...(m.keywords.length ? { keywords: m.keywords } : {}), ...(m.notes ? { notes: m.notes } : {}),
  };
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The files to deposit: the current version of a file, or a document as DOCX and HTML. Read under the caller's permissions. */
export async function depositFiles(tx: Tx, resourceId: string): Promise<{ name: string; data: Buffer; mime: string }[]> {
  const [r] = await tx<{ kind: string; title: string }[]>`select kind::text, title from resources where id = ${resourceId} and deleted_at is null`;
  if (!r) return [];
  const base = r.title.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().slice(0, 100) || 'output';
  if (r.kind === 'file') {
    const [v] = await tx<{ storageKey: string; filename: string; mimeType: string; scanStatus: string }[]>`
      select v.storage_key, v.filename, v.mime_type, v.scan_status from files f join file_versions v on v.id = f.current_version_id where f.resource_id = ${resourceId}`;
    if (!v || v.scanStatus === 'infected') return [];
    return [{ name: v.filename, data: await getObject(v.storageKey), mime: v.mimeType }];
  }
  if (r.kind === 'document') {
    const [d] = await tx<{ contentJson: unknown }[]>`select content_json from documents where resource_id = ${resourceId}`;
    if (!d?.contentJson) return [];
    return [
      { name: `${base}.docx`, data: Buffer.from(await jsonToDocx(d.contentJson, { title: r.title })), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
      { name: `${base}.html`, data: Buffer.from(`<!doctype html><meta charset="utf-8"><title>${esc(r.title)}</title><h1>${esc(r.title)}</h1>\n${jsonToHtml(d.contentJson)}`), mime: 'text/html' },
    ];
  }
  return [];
}

/** Creates a draft deposition on Zenodo and uploads the files. Returns the draft's id and its review page. */
export async function createZenodoDraft(meta: DepositMetadata, files: { name: string; data: Buffer; mime: string }[]) {
  const token = process.env.ZENODO_TOKEN;
  if (!token) throw new Error('Zenodo is not configured (ZENODO_TOKEN).');
  const h = { authorization: `Bearer ${token}` };
  const res = await fetch(`${zenodoBase()}/api/deposit/depositions`, {
    method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ metadata: zenodoMetadata(meta) }), signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Zenodo refused the deposition (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const dep = (await res.json()) as { id: number; links: { bucket: string; html: string } };
  for (const f of files) {
    const up = await fetch(`${dep.links.bucket}/${encodeURIComponent(f.name)}`, {
      method: 'PUT', headers: { ...h, 'content-type': 'application/octet-stream' }, body: new Uint8Array(f.data), signal: AbortSignal.timeout(300_000),
    });
    if (!up.ok) throw new Error(`Uploading ${f.name} to Zenodo failed (${up.status}). The draft ${dep.id} exists on Zenodo; finish or delete it there.`);
  }
  return { id: String(dep.id), url: dep.links.html };
}
