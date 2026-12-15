import 'server-only';
import { mkdir, readFile, writeFile, unlink, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { signToken } from './crypto';

/**
 * Object storage abstraction. `local` stores blobs on disk (single-server / institutional self-hosting);
 * `s3` targets any S3-compatible store (e.g. a European provider, MinIO, Ceph). Downloads always use
 * short-lived signed URLs issued after a permission check.
 */
const driver = (process.env.STORAGE_DRIVER || 'local') as 'local' | 's3';
const localDir = resolve(process.env.STORAGE_LOCAL_DIR || './storage');

let s3: S3Client | null = null;
function s3c() {
  if (!s3) s3 = new S3Client({
    region: process.env.S3_REGION || 'eu-central-1',
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: !!process.env.S3_ENDPOINT,
    credentials: process.env.S3_ACCESS_KEY ? { accessKeyId: process.env.S3_ACCESS_KEY, secretAccessKey: process.env.S3_SECRET_KEY || '' } : undefined,
  });
  return s3;
}
const bucket = () => process.env.S3_BUCKET || 'systohm';

function safeLocalPath(key: string) {
  if (!/^[a-zA-Z0-9/_.-]+$/.test(key) || key.includes('..')) throw new Error('Invalid storage key');
  return join(localDir, key);
}

export async function putObject(key: string, data: Buffer, contentType: string) {
  if (driver === 's3') {
    await s3c().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: data, ContentType: contentType, ServerSideEncryption: 'AES256' }));
    return;
  }
  const p = safeLocalPath(key);
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, data, { mode: 0o600 });
}

export async function getObject(key: string): Promise<Buffer> {
  if (driver === 's3') {
    const r = await s3c().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
  return readFile(safeLocalPath(key));
}

export function localStream(key: string) {
  return createReadStream(safeLocalPath(key));
}

export async function localSize(key: string) {
  return (await stat(safeLocalPath(key))).size;
}

export async function deleteObject(key: string) {
  if (driver === 's3') { await s3c().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key })); return; }
  await unlink(safeLocalPath(key)).catch(() => {});
}

/** Time-limited URL (default 5 minutes). */
export async function signedUrl(key: string, filename: string, mime: string, inline: boolean, ttl = 300) {
  const disposition = `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(filename)}`;
  if (driver === 's3') {
    return getSignedUrl(s3c(), new GetObjectCommand({ Bucket: bucket(), Key: key, ResponseContentDisposition: disposition, ResponseContentType: mime }), { expiresIn: ttl });
  }
  const token = signToken({ k: key, f: filename, m: mime, i: inline ? 1 : 0 }, ttl);
  return `/api/blob?t=${encodeURIComponent(token)}`;
}

export const storageDriver = driver;
