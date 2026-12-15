import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { mapToSvg } from '@/lib/map-svg';
import type { MapSnapshot } from '@/lib/map-model';

/** Exports a map the user can view, as SVG (image) or JSON (re-importable). Read under row-level security. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await getCurrentUser();
  if (!u) return new NextResponse('Unauthorized', { status: 401 });
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse('Not found', { status: 404 });
  const m = await asUser(u.id, async (tx) => (await tx<{ title: string; mapType: string; snapshot: MapSnapshot; updatedAt: Date }[]>`
    select r.title, m.map_type, m.snapshot, m.updated_at from maps m join resources r on r.id = m.resource_id where m.resource_id = ${id} and r.deleted_at is null`)[0]);
  if (!m) return new NextResponse('Not found', { status: 404 });
  const base = (m.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 80) || 'map').replace(/\s+/g, '-');
  const ascii = base.replace(/[^\x20-\x7e]/g, '_');
  const disp = (ext: string) => `attachment; filename="${ascii}.${ext}"; filename*=UTF-8''${encodeURIComponent(base)}.${ext}`;
  if (req.nextUrl.searchParams.get('format') === 'json') {
    return new NextResponse(JSON.stringify({ format: 'systohm-map', version: 1, title: m.title, mapType: m.mapType, exportedAt: new Date().toISOString(), snapshot: m.snapshot }, null, 2),
      { headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': disp('json'), 'cache-control': 'no-store' } });
  }
  if (req.nextUrl.searchParams.get('format') === 'print') {
    // Print view for “Save as PDF”: the drawing on its own page, printed as soon as it has loaded.
    const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(m.title)}</title>
<style>@page{size:A4 landscape;margin:12mm}body{margin:0;font:12px system-ui,sans-serif;color:#18201B}h1{font-size:16px;margin:0 0 8px}svg{width:100%;height:auto;max-height:170mm}</style>
<h1>${esc(m.title)}</h1>${mapToSvg(m.snapshot, {})}
<script>addEventListener('load',()=>setTimeout(()=>print(),250))</script></html>`;
    return new NextResponse(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' } });
  }
  const inline = req.nextUrl.searchParams.get('inline') === '1';
  return new NextResponse(mapToSvg(m.snapshot, { title: inline ? undefined : m.title }), {
    headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'content-disposition': inline ? 'inline' : disp('svg'), 'cache-control': 'private, no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'x-content-type-options': 'nosniff' },
  });
}
