import { type NextRequest } from 'next/server';
import { Readable } from 'node:stream';
import { verifyToken } from '@/lib/crypto';
import { localStream, localSize } from '@/lib/storage';

/** Serves local-storage blobs for short-lived signed tokens issued after a permission check. */
export async function GET(req: NextRequest) {
  const t = verifyToken<{ k: string; f: string; m: string; i: number }>(req.nextUrl.searchParams.get('t') ?? '');
  if (!t) return new Response('This link has expired. Go back and open the file again.', { status: 410 });
  try {
    const size = await localSize(t.k);
    const stream = Readable.toWeb(localStream(t.k)) as ReadableStream;
    return new Response(stream, {
      headers: {
        'Content-Type': t.i ? t.m : 'application/octet-stream',
        'Content-Length': String(size),
        'Content-Disposition': `${t.i ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(t.f)}`,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        // PDFs need the browser's built-in viewer; everything else is sandboxed.
        'Content-Security-Policy': t.i && t.m === 'application/pdf' ? "default-src 'none'; object-src 'self'" : "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch { return new Response('Not found', { status: 404 }); }
}
