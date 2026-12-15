import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser, rateLimit } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource } from '@/lib/resources';
import { putObject } from '@/lib/storage';
import { scanBuffer } from '@/lib/scan';
import { audit } from '@/lib/events';

const SIGNATURES: [string, number[]][] = [['png', [0x89, 0x50, 0x4e, 0x47]], ['jpg', [0xff, 0xd8, 0xff]], ['gif', [0x47, 0x49, 0x46, 0x38]], ['webp', [0x52, 0x49, 0x46, 0x46]]];

/** Upload an image into a document. The image inherits the document's permissions. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  if (!(await rateLimit(`img:${u.id}`, 60, 3600))) return NextResponse.json({ error: 'Too many uploads. Try again later.' }, { status: 429 });
  const fd = await req.formData();
  const f = fd.get('file');
  if (!(f instanceof File)) return NextResponse.json({ error: 'No file received.' }, { status: 400 });
  if (f.size > 10 * 1024 * 1024) return NextResponse.json({ error: 'Images must be smaller than 10 MB.' }, { status: 413 });
  const buf = Buffer.from(await f.arrayBuffer());
  const ext = SIGNATURES.find(([, sig]) => sig.every((b, i) => buf[i] === b))?.[0];
  if (!ext) return NextResponse.json({ error: 'Only PNG, JPEG, GIF and WebP images can be inserted.' }, { status: 415 });
  const scan = await scanBuffer(buf);
  if (scan === 'infected') return NextResponse.json({ error: 'The malware scanner rejected this file.' }, { status: 422 });
  const name = `${crypto.randomUUID()}.${ext}`;
  const ok = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'document');
    if (!r || r.level < 3) return false;
    await putObject(`doc-images/${id}/${name}`, buf, `image/${ext === 'jpg' ? 'jpeg' : ext}`);
    await audit(tx, 'document.image_uploaded', { resourceId: id, new: { name, bytes: buf.length, scan } });
    return true;
  });
  if (!ok) return NextResponse.json({ error: 'You cannot edit this document.' }, { status: 403 });
  return NextResponse.json({ url: `/api/docs/${id}/images/${name}` });
}
