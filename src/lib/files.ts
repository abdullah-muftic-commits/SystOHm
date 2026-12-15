import 'server-only';
import { randomUUID, createHash } from 'node:crypto';
import mime from 'mime-types';
import type { Tx } from './db';
import { sys } from './db';
import { putObject } from './storage';
import { scanBuffer } from './scan';
import { extractText, EXTRACTABLE } from './extract';
import { getSettings } from './settings';
import { UserError } from './action';

/** Content types that a browser could execute; they are always served as downloads, never inline. */
const ACTIVE_TYPES = /^(text\/html|image\/svg\+xml|application\/xhtml\+xml|text\/xml|application\/xml|application\/javascript)/;
export const isInlineSafe = (m: string) => /^(image\/(png|jpeg|gif|webp|avif)|application\/pdf|text\/plain|text\/csv|audio\/|video\/)/.test(m) && !ACTIVE_TYPES.test(m);

export function fileExt(name: string) { return (name.split('.').pop() ?? '').toLowerCase(); }
export const sha256hex = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** Validates an upload against the configured size limit, blocked extensions and storage quota. */
export async function validateUpload(name: string, size: number) {
  const s = await getSettings();
  const ext = fileExt(name);
  if (!name.trim() || name.length > 255) throw new UserError('File names must be between 1 and 255 characters.');
  if (s.storage.blockedExtensions.includes(ext)) throw new UserError(`“.${ext}” files cannot be uploaded for security reasons.`);
  if (size > s.storage.maxUploadMb * 1024 * 1024) throw new UserError(`“${name}” is larger than the ${s.storage.maxUploadMb} MB upload limit.`);
  const [{ used }] = await sys<{ used: string }[]>`select coalesce(sum(size_bytes), 0)::text as used from file_versions`;
  if (Number(used) + size > s.storage.quotaGb * 1024 ** 3) throw new UserError('The platform storage quota is full. Ask an administrator to free space or raise the quota.');
}

/** Detects the real type of common formats from their first bytes, so a renamed executable is not trusted by its name. */
export function sniff(buf: Buffer, name: string) {
  const h = buf.subarray(0, 8);
  if (h[0] === 0x4d && h[1] === 0x5a) throw new UserError('Executable files cannot be uploaded.');
  if (h[0] === 0x7f && h[1] === 0x45 && h[2] === 0x4c && h[3] === 0x46) throw new UserError('Executable files cannot be uploaded.');
  const byName = mime.lookup(name) || 'application/octet-stream';
  if (h.subarray(0, 4).toString() === '%PDF') return 'application/pdf';
  if (h[0] === 0x89 && h[1] === 0x50) return 'image/png';
  if (h[0] === 0xff && h[1] === 0xd8) return 'image/jpeg';
  return byName;
}

export type StoredVersion = { versionId: string; mime: string; size: number; sha: string; scan: string; text: string | null; key: string };

/** Scans, stores and (for small files) indexes a blob. Infected files are rejected and never stored. */
export async function storeBlob(resourceId: string, buf: Buffer, name: string): Promise<StoredVersion> {
  const mimeType = sniff(buf, name);
  const scan = await scanBuffer(buf);
  if (scan === 'infected') throw new UserError(`The malware scanner rejected “${name}”. The file was not stored.`);
  const versionId = randomUUID();
  const key = `files/${resourceId}/${versionId}`;
  await putObject(key, buf, mimeType);
  const text = buf.length <= 20 * 1024 * 1024 && EXTRACTABLE.test(name) ? await extractText(buf, name) : null;
  return { versionId, mime: mimeType, size: buf.length, sha: sha256hex(buf), scan, text, key };
}

export async function insertVersion(tx: Tx, resourceId: string, v: StoredVersion, name: string, userId: string, note: string | null) {
  const [{ n }] = await tx<{ n: number }[]>`select coalesce(max(version_number), 0)::int as n from file_versions where resource_id = ${resourceId}`;
  await tx`insert into file_versions(id, resource_id, version_number, storage_key, filename, mime_type, size_bytes, sha256, scan_status, extracted_text, change_note, uploaded_by)
           values (${v.versionId}, ${resourceId}, ${n + 1}, ${v.key}, ${name}, ${v.mime}, ${v.size}, ${v.sha}, ${v.scan}, ${v.text}, ${note}, ${userId})`;
  if (v.text === null && v.size > 20 * 1024 * 1024 && EXTRACTABLE.test(name))
    await sys`insert into jobs(kind, payload, dedupe_key) values ('extract_text', ${sys.json({ versionId: v.versionId } as never)}, ${`extract:${v.versionId}`}) on conflict do nothing`;
  return n + 1;
}
