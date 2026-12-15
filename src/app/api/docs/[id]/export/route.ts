import { type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource } from '@/lib/resources';
import { audit } from '@/lib/events';
import { jsonToHtml, jsonToMarkdown, jsonToDocx } from '@/lib/editor/convert';
import { slugify } from '@/lib/utils';

/**
 * Export a document. Formats: docx, md, html, print (a print-ready page the browser saves as PDF —
 * the platform does not render PDFs itself). Exports respect access and download restrictions and are audited.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const format = req.nextUrl.searchParams.get('format') ?? 'html';
  const u = await getCurrentUser();
  if (!u) return new Response('Unauthorised', { status: 401 });
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'document');
    if (!r) return null;
    if (r.metadata?.downloadsRestricted && r.level < 3) return 'restricted' as const;
    const [doc] = await tx<{ contentJson: unknown }[]>`select content_json from documents where resource_id = ${id}`;
    await audit(tx, 'document.exported', { resourceId: id, new: { format } });
    return { r, json: doc.contentJson };
  });
  if (!d) return new Response('Not found', { status: 404 });
  if (d === 'restricted') return new Response('Downloads of this document are restricted to its editors.', { status: 403 });
  const base = slugify(d.r.title) || 'document';
  const html = jsonToHtml(d.json);
  if (format === 'md') return file(`# ${d.r.title}\n\n${jsonToMarkdown(d.json)}`, 'text/markdown; charset=utf-8', `${base}.md`);
  if (format === 'docx') return file(new Uint8Array(await jsonToDocx(d.json, { title: d.r.title, author: d.r.createdByName ?? undefined })), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', `${base}.docx`);
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(d.r.title)}</title>
<link rel="stylesheet" href="/vendor/katex/katex.min.css">
<style>body{font:16px/1.65 Georgia,'Times New Roman',serif;color:#2a2420;max-width:46rem;margin:3rem auto;padding:0 1.5rem}h1,h2,h3{font-family:Georgia,serif;line-height:1.25}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #DCE1D9;padding:.4rem .6rem;vertical-align:top}th{background:#EEF1EC}blockquote{border-left:3px solid #163020;margin:0;padding-left:1rem;color:#5A665E}
pre{background:#f6f1ea;padding:1rem;overflow:auto}ins{background:#e3f1e5;text-decoration:none}del{background:#f8e2dc}.meta{color:#8a7f74;font-size:.8rem;border-bottom:1px solid #e7dfd4;padding-bottom:.6rem;margin-bottom:1.5rem}
ul[data-type=taskList]{list-style:none;padding-left:.2rem}ul[data-type=taskList] li{display:flex;gap:.5rem}@media print{body{margin:0}}</style></head>
<body><h1>${esc(d.r.title)}</h1><div class="meta">${esc(d.r.groupName ?? 'SystOHm Connect')} · exported ${new Date().toISOString().slice(0, 10)} · status: ${esc(d.r.status)}</div>${html}
${format === 'print' ? '<script>window.addEventListener("load",()=>setTimeout(()=>window.print(),300))</script>' : ''}</body></html>`;
  if (format === 'print') return new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'unsafe-inline'; img-src 'self' data:" } });
  return file(page, 'text/html; charset=utf-8', `${base}.html`);
}

function esc(s: string) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)); }
function file(body: string | Uint8Array, type: string, name: string) {
  return new Response(body as BodyInit, { headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store' } });
}
