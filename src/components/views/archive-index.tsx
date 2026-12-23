'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Dialog as D } from 'radix-ui';
import { ArrowRight, Check, Copy, Download, Eye, Link2, Pin, Quote, ShieldCheck, ShieldQuestion, ShieldAlert, X, ExternalLink, FolderOpen, FileText } from 'lucide-react';
import { useToast } from '@/components/ui-client';
import { Badge, GroupTag, btn } from '@/components/ui';
import { DocStatus } from '@/components/items';
import { cn, formatBytes } from '@/lib/utils';
import { Pattern, Swatch } from '@/components/pattern';
import { RestoreItem } from './repository-client';

/** One record of the repository index, serialised for the client. Everything here was already visible to the viewer. */
export type IndexRow = {
  id: string; kind: string; visibility: string; title: string; description: string | null; status: string; category: string | null; tags: string[]; locked: boolean; pinned: boolean;
  createdAt: string; updatedAt: string; deletedAt: string | null; createdByName: string | null; updatedByName: string | null;
  groupCode: string | null; groupColor: string | null; shared: string[] | null; mime: string | null; size: string | null; versions: number | null;
  scan: string | null; children: number | null; doi: string | null; licence: string | null; citation: string | null; href: string;
};

const ACTION_REF = 'COST Action CA25122 – Systems Thinking for One Health implementation (SystOHm)';

/** Short internal reference shown in the index, derived from the item's identifier (not an official document number). */
export const refOf = (r: { kind: string; id: string }) => `${r.kind === 'folder' ? 'DIR' : r.kind === 'document' ? 'DOC' : 'FILE'}-${r.id.slice(0, 6).toUpperCase()}`;

const MIME: [RegExp, string][] = [
  [/pdf/, 'PDF'], [/wordprocessingml|msword/, 'DOCX'], [/spreadsheetml|ms-excel/, 'XLSX'], [/presentationml|powerpoint/, 'PPTX'], [/csv/, 'CSV'],
  [/markdown/, 'MD'], [/text\/plain/, 'TXT'], [/png/, 'PNG'], [/jpe?g/, 'JPG'], [/svg/, 'SVG'], [/webp/, 'WEBP'], [/zip|compressed/, 'ZIP'], [/json/, 'JSON'], [/xml/, 'XML'],
];
export function formatOf(r: { kind: string; mime: string | null; title: string }) {
  if (r.kind === 'folder') return 'Folder';
  if (r.kind === 'document') return 'Online doc';
  const hit = r.mime && MIME.find(([re]) => re.test(r.mime!));
  if (hit) return hit[1];
  const ext = r.title.match(/\.([a-z0-9]{1,5})$/i)?.[1];
  return ext ? ext.toUpperCase() : r.mime?.split('/')[1]?.replace(/^(x-|vnd\.)/, '').split(/[.+]/)[0]?.toUpperCase().slice(0, 8) || 'FILE';
}
const isoDay = (s: string | null) => (s ? new Date(s).toISOString().slice(0, 10) : '—');
const doiUrl = (d: string | null) => (d ? (/^https?:\/\//.test(d) ? d : `https://doi.org/${d.replace(/^doi:\s*/i, '')}`) : null);

/** A suggested reference — deliberately without an author, which the platform cannot know for certain. */
function citationOf(r: IndexRow, origin: string) {
  if (r.citation) return { text: r.citation, recorded: true };
  const year = new Date(r.createdAt).getFullYear();
  const where = doiUrl(r.doi) ?? origin + r.href;
  return { text: `${r.title}${r.groupCode ? ` [${r.groupCode}]` : ''}. ${ACTION_REF}, ${year}. Available at: ${where}`, recorded: false };
}

function useCopy() {
  const toast = useToast();
  const [done, setDone] = useState<string | null>(null);
  const copy = async (key: string, text: string, message: string) => {
    try { await navigator.clipboard.writeText(text); setDone(key); toast('success', message); setTimeout(() => setDone((d) => (d === key ? null : d)), 1800); }
    catch { toast('info', text); }
  };
  return { done, copy };
}

const iconBtn = 'relative z-10 grid h-8 w-8 place-items-center rounded-sm border border-transparent text-muted transition-colors duration-200 ease-out hover:border-line hover:bg-surface hover:text-ink';

export function ArchiveIndex({ rows, trash }: { rows: IndexRow[]; trash: boolean }) {
  const [preview, setPreview] = useState<IndexRow | null>(null);
  const { done, copy } = useCopy();
  return (
    <>
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div aria-hidden className="eyebrow hidden grid-cols-[9.5rem_minmax(0,1fr)_14rem_7.5rem] gap-x-4 border-b border-line bg-surface-2 px-4 py-2 2xl:grid">
          <span>Reference</span><span>Title</span><span>Record</span><span className="text-right">Actions</span>
        </div>
        <ul role="list" aria-label="Repository records" className="divide-y divide-line">
          {rows.map((r) => {
            const fmt = formatOf(r);
            const canDownload = r.kind === 'file' && r.scan !== 'infected' && !trash;
            return (
              <li key={r.id} className="row-archival grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3 md:grid-cols-[9.5rem_minmax(0,1fr)_auto] 2xl:grid-cols-[9.5rem_minmax(0,1fr)_14rem_7.5rem]">
                {/* 1 · reference */}
                <div className="hidden min-w-0 items-center gap-3 md:flex">
                  <Swatch code={r.groupCode} color={r.groupColor} size={44} seed={r.id} />
                  <span className="min-w-0 text-[13px] leading-5 text-muted"><span className="block truncate font-semibold text-ink">{r.groupCode ?? 'Action'}</span>
                    <span className="block truncate font-mono text-[11px]" title="Internal reference derived from the record identifier">{refOf(r)}</span></span>
                </div>
                {/* 2 · title and abstract */}
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    {r.pinned && <Pin className="h-3 w-3 shrink-0 text-accent" aria-label="Pinned" />}
                    <Link href={r.href} className={cn('line-clamp-2 break-words text-[1.0625rem] font-semibold leading-6 text-ink outline-none after:absolute after:inset-0 after:content-[""] focus-visible:outline-none', r.kind === 'folder' && 'font-medium')}>
                      {r.title}
                    </Link>
                    <span className="shrink-0 md:hidden"><GroupTag code={r.groupCode} color={r.groupColor} /></span>
                  </div>
                  {r.description && <p className="mt-0.5 truncate text-[13px] text-muted">{r.description}</p>}
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
                    {r.kind === 'document' && <DocStatus status={r.status} locked={r.locked} />}
                    {r.kind === 'file' && r.status !== 'working' && <Badge tone={r.status === 'approved' ? 'success' : 'info'}>{r.status}</Badge>}
                    <span className="capitalize">{r.visibility.replaceAll('_', ' ')}</span>
                    {r.versions ? <span className="font-mono">v{r.versions}</span> : null}
                    {r.kind === 'file' && (r.scan === 'clean' ? <span title="Malware scan passed"><ShieldCheck className="h-3.5 w-3.5 text-success" /></span> : r.scan === 'infected' ? <span title="Blocked by the malware scan"><ShieldAlert className="h-3.5 w-3.5 text-danger" /></span> : r.scan === 'not_scanned' ? <span title="Not scanned — no scanner configured"><ShieldQuestion className="h-3.5 w-3.5" /></span> : null)}
                    {r.shared?.length ? <span className="font-mono" title="Appears in these group repositories (same item, no copies)">↔ {r.shared.join(' · ')}</span> : null}
                    {r.tags.slice(0, 3).map((t) => <span key={t} className="bg-surface-2 px-1.5 text-ink-2">#{t}</span>)}
                  </div>
                </div>
                {/* 3 · record metadata */}
                <div className="hidden min-w-0 2xl:block">
                  {r.category ? <span className="inline-block max-w-full truncate rounded-sm border border-line bg-surface-2 px-1.5 py-px text-[11px] text-ink-2">{r.category}</span> : <span className="text-[11px] text-muted">Uncategorised</span>}
                  <div className="mt-1 truncate font-mono text-[11px] tabular-nums text-muted" title={`${trash ? 'Deleted' : 'Updated'}${r.updatedByName && !trash ? ` by ${r.updatedByName}` : ''}`}>
                    <time dateTime={trash ? r.deletedAt ?? undefined : r.updatedAt}>{isoDay(trash ? r.deletedAt : r.updatedAt)}</time>
                    <span className="mx-1.5 text-line-strong">•</span>{fmt}
                    {r.kind === 'folder' ? <><span className="mx-1.5 text-line-strong">•</span>{r.children ?? 0} {(r.children ?? 0) === 1 ? 'item' : 'items'}</> : r.size ? <><span className="mx-1.5 text-line-strong">•</span>{formatBytes(Number(r.size))}</> : null}
                  </div>
                </div>
                {/* 4 · actions */}
                <div className="flex items-center justify-end gap-0.5">
                  {trash ? <span className="relative z-10"><RestoreItem id={r.id} /></span> : <>
                    <button type="button" className={iconBtn} onClick={() => setPreview(r)} aria-label={`Quick preview: ${r.title}`} title="Quick preview"><Eye className="h-4 w-4" /></button>
                    <button type="button" className={iconBtn} aria-label={`Copy link to ${r.title}`} title="Copy link"
                      onClick={() => copy(`l:${r.id}`, window.location.origin + r.href, 'Link copied to clipboard')}>
                      {done === `l:${r.id}` ? <Check className="h-4 w-4 text-primary" /> : <Link2 className="h-4 w-4" />}
                    </button>
                    {canDownload
                      ? <a className={iconBtn} href={`/api/files/${r.id}/download`} download aria-label={`Download ${r.title}`} title="Download"><Download className="h-4 w-4" /></a>
                      : <span className="hidden w-8 2xl:block" aria-hidden />}
                    <ArrowRight aria-hidden className="row-arrow ml-1 hidden h-4 w-4 text-muted 2xl:block" />
                  </>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <PreviewDrawer row={preview} onClose={() => setPreview(null)} />
    </>
  );
}

/** Right-hand slide-over with the record's metadata, abstract and a copyable reference. Escape closes it. */
function PreviewDrawer({ row, onClose }: { row: IndexRow | null; onClose: () => void }) {
  const { done, copy } = useCopy();
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const cite = row ? citationOf(row, origin) : null;
  const doi = row ? doiUrl(row.doi) : null;
  return (
    <D.Root open={!!row} onOpenChange={(o) => { if (!o) onClose(); }}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-[var(--overlay)] animate-fade-in" />
        <D.Content aria-describedby={undefined} className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col border-l border-line bg-surface animate-slide-in-right focus:outline-none">
          {row && cite && (
            <>
              <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-6">
                <span className="font-mono text-[11px] tracking-[0.06em] text-muted">{row.groupCode ?? 'ACTION'} <span className="text-line-strong">•</span> {refOf(row)}</span>
                <span className="font-mono text-[11px] text-muted">{formatOf(row)}</span>
                <D.Close className="ml-auto grid h-8 w-8 place-items-center rounded-sm text-muted transition-colors hover:bg-surface-2 hover:text-ink" aria-label="Close preview (Esc)"><X className="h-4 w-4" /></D.Close>
              </div>
              <div className="h-24 shrink-0 overflow-hidden"><Pattern code={row.groupCode} color={row.groupColor} seed={row.id} cols={12} rows={2} className="h-full w-full" /></div>
              <div className="flex-1 overflow-y-auto px-6 py-6">
                <D.Title className="font-display text-[1.9rem] leading-[1.15] text-ink">{row.title}</D.Title>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <GroupTag code={row.groupCode} color={row.groupColor} />
                  {row.category && <span className="rounded-sm border border-line bg-surface-2 px-1.5 py-px text-[11px] text-ink-2">{row.category}</span>}
                  {row.kind === 'document' && <DocStatus status={row.status} locked={row.locked} />}
                </div>

                <section className="mt-6">
                  <h3 className="eyebrow mb-2">Abstract</h3>
                  <p className={cn('text-[0.95rem] leading-relaxed', row.description ? 'text-ink-2' : 'italic text-muted')}>{row.description || 'No abstract or description has been provided for this record.'}</p>
                </section>

                <section className="mt-6">
                  <h3 className="eyebrow mb-2">Record</h3>
                  <dl className="grid grid-cols-2 border-l border-t border-line text-sm">
                    {([
                      ['Working group', row.groupCode ? <GroupTag code={row.groupCode} color={row.groupColor} /> : 'Action-wide'],
                      ['Shared with', row.shared?.length ? <span className="font-mono text-xs">{row.shared.join(' · ')}</span> : '—'],
                      ['Added by', row.createdByName ?? '—'],
                      ['Created', <span key="c" className="font-mono text-xs tabular-nums">{isoDay(row.createdAt)}</span>],
                      ['Last edited', <span key="u"><span className="font-mono text-xs tabular-nums">{isoDay(row.updatedAt)}</span>{row.updatedByName ? <span className="block text-xs text-muted">{row.updatedByName}</span> : null}</span>],
                      [row.kind === 'folder' ? 'Contents' : 'Format', <span key="f" className="font-mono text-xs">{row.kind === 'folder' ? `${row.children ?? 0} ${(row.children ?? 0) === 1 ? 'item' : 'items'}` : `${formatOf(row)}${row.size ? ` • ${formatBytes(Number(row.size))}` : ''}${row.versions && row.versions > 1 ? ` • v${row.versions}` : ''}`}</span>],
                      ['Licence', row.licence ?? '—'],
                      ['DOI', doi ? <a key="d" href={doi} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all font-mono text-xs text-cobalt underline-offset-2 hover:underline">{row.doi}<ExternalLink className="h-3 w-3 shrink-0" /></a> : '—'],
                    ] as [string, React.ReactNode][]).map(([k, v]) => (
                      <div key={k} className="min-w-0 border-b border-r border-line px-3 py-2.5">
                        <dt className="eyebrow text-[10px]">{k}</dt>
                        <dd className="mt-1 min-w-0 break-words text-ink">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </section>

                {row.kind !== 'folder' && (
                  <section className="mt-6">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="eyebrow flex items-center gap-1.5"><Quote className="h-3 w-3" />{cite.recorded ? 'Cite this document' : 'Suggested reference'}</h3>
                      <button type="button" onClick={() => copy('cite', cite.text, 'Citation copied to clipboard')} className={btn('secondary', 'xs')} aria-label="Copy citation">
                        {done === 'cite' ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}{done === 'cite' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap break-words border border-line bg-surface-2 px-3.5 py-3 font-mono text-[12px] leading-relaxed text-ink-2">{cite.text}</pre>
                    {!cite.recorded && <p className="mt-1.5 text-xs text-muted">No citation has been recorded for this item. Add the authors before citing it.</p>}
                  </section>
                )}
              </div>
              <div className="shrink-0 space-y-2 border-t border-line bg-bg px-6 py-4">
                {row.kind === 'file' && row.scan !== 'infected'
                  ? <a href={`/api/files/${row.id}/download`} download className={btn('primary', 'lg', 'w-full')}><Download className="h-4 w-4" />Download{row.size ? <span className="font-mono text-xs opacity-80">{formatOf(row)} • {formatBytes(Number(row.size))}</span> : null}</a>
                  : <Link href={row.href} className={btn('primary', 'lg', 'w-full')}>{row.kind === 'folder' ? <><FolderOpen className="h-4 w-4" />Open folder</> : <><FileText className="h-4 w-4" />Open document</>}</Link>}
                <div className="flex items-center justify-between text-sm">
                  {row.kind === 'file' ? <Link href={row.href} className="inline-flex items-center gap-1 text-ink-2 hover:text-ink">Open full record<ArrowRight className="h-3.5 w-3.5" /></Link> : <span />}
                  <button type="button" className="inline-flex items-center gap-1.5 text-ink-2 hover:text-ink" onClick={() => copy('link', origin + row.href, 'Link copied to clipboard')}>
                    {done === 'link' ? <Check className="h-3.5 w-3.5 text-primary" /> : <Link2 className="h-3.5 w-3.5" />}Copy link
                  </button>
                </div>
              </div>
            </>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
