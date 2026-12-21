import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronRight, GitCompareArrows } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource } from '@/lib/resources';
import { jsonToText } from '@/lib/editor/extensions';
import { jsonToHtml } from '@/lib/editor/convert';
import { diffText } from '@/lib/diff';
import { Card, Badge, PageHeader, Avatar } from '@/components/ui';
import { fmtDateTime } from '@/lib/time';
import { RestoreButton } from './restore';
import { cn } from '@/lib/utils';

const KIND_TONE = { auto: 'neutral', named: 'primary', restore: 'ochre', approval: 'success', import: 'info', initial: 'neutral' } as const;
const KIND_LABEL = { auto: 'Autosave', named: 'Named', restore: 'Restore', approval: 'Approved', import: 'Imported', initial: 'Created' } as const;

export default async function Versions({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ a?: string; b?: string; view?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'document');
    if (!r) return null;
    const versions = await tx<{ id: string; versionNumber: number; name: string | null; kind: keyof typeof KIND_LABEL; createdAt: Date; createdBy: string | null; byName: string | null }[]>`
      select id, version_number, name, kind, created_at, created_by, app.display_name(created_by) as by_name from document_versions where resource_id = ${id} order by version_number desc`;
    const [cur] = await tx<{ contentJson: unknown }[]>`select content_json from documents where resource_id = ${id}`;
    const pick = async (vid?: string) => vid && vid !== 'current' ? (await tx<{ contentJson: unknown }[]>`select content_json from document_versions where id = ${vid} and resource_id = ${id}`)[0]?.contentJson : cur.contentJson;
    const a = sp.a ?? versions[1]?.id ?? versions[0]?.id, b = sp.b ?? 'current';
    return { r, versions, aJson: await pick(a), bJson: await pick(b), a, b, viewJson: sp.view ? await pick(sp.view) : null };
  });
  if (!d) notFound();
  const { r, versions } = d;
  const diff = diffText(jsonToText(d.aJson), jsonToText(d.bJson));
  const changes = diff.flat().filter((p) => p.type !== 'same').length;
  const label = (v: string) => v === 'current' ? 'Current text' : `Version ${versions.find((x) => x.id === v)?.versionNumber ?? '?'}`;
  return (
    <div className="mx-auto max-w-6xl">
      <nav className="mb-3 flex items-center gap-1 text-xs text-muted"><Link href={`/docs/${id}`} className="hover:text-ink">{r.title}</Link><ChevronRight className="h-3 w-3" />Versions</nav>
      <PageHeader title="Version history" subtitle="Every save is kept. Compare any two versions or restore an earlier one — restoring is itself recorded and can be undone." icon={<GitCompareArrows />} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <Card className="max-h-[75vh] overflow-y-auto p-2">
          <ol className="space-y-1">
            {versions.map((v) => (
              <li key={v.id} className={cn('rounded-xl p-2.5 transition', (d.a === v.id || d.b === v.id) ? 'bg-primary-soft/60' : 'hover:bg-surface-2')}>
                <div className="flex items-center gap-2">
                  <Avatar id={v.createdBy ?? undefined} name={v.byName} size={22} />
                  <span className="text-sm font-medium text-ink">v{v.versionNumber}</span>
                  <Badge tone={KIND_TONE[v.kind]}>{KIND_LABEL[v.kind]}</Badge>
                </div>
                {v.name && <div className="mt-1 text-sm text-ink-2">{v.name}</div>}
                <div className="mt-0.5 text-xs text-muted">{fmtDateTime(v.createdAt, u.timezone)} · {v.byName ?? 'System'}</div>
                <div className="mt-1.5 flex flex-wrap gap-2 text-xs">
                  <Link className="text-primary hover:underline" href={`?a=${v.id}&b=current`}>Compare with current</Link>
                  <Link className="text-primary hover:underline" href={`?a=${d.a}&b=${v.id}`}>Set as “new”</Link>
                  <Link className="text-primary hover:underline" href={`?a=${d.a}&b=${d.b}&view=${v.id}`}>Read</Link>
                  {r.level >= 3 && !r.locked && <RestoreButton id={id} versionId={v.id} n={v.versionNumber} />}
                </div>
              </li>
            ))}
          </ol>
        </Card>
        <div className="min-w-0 space-y-4">
          {d.viewJson ? (
            <Card className="p-8"><div className="mb-4 flex items-center justify-between"><Badge>Reading {label(sp.view!)}</Badge><Link href={`?a=${d.a}&b=${d.b}`} className="text-xs text-primary">Back to comparison</Link></div>
              <div className="prose-sc" dangerouslySetInnerHTML={{ __html: jsonToHtml(d.viewJson) }} /></Card>
          ) : (
            <Card className="p-6 sm:p-8">
              <div className="mb-5 flex flex-wrap items-center gap-2 text-sm">
                <span className="rounded-lg bg-danger/10 px-2 py-0.5 text-danger">{label(d.a!)}</span><span className="text-muted">→</span>
                <span className="rounded-lg bg-success/10 px-2 py-0.5 text-success">{label(d.b)}</span>
                <span className="ml-auto text-xs text-muted">{changes ? `${changes} change${changes === 1 ? '' : 's'}` : 'No text differences'}</span>
              </div>
              <div className="space-y-3 font-[450] leading-relaxed text-ink-2">
                {diff.map((para, i) => (
                  <p key={i} className={cn(para.every((x) => x.type === 'same') && 'text-muted')}>
                    {para.map((x, j) => x.type === 'same' ? <span key={j}>{x.text}</span>
                      : x.type === 'add' ? <ins key={j} className="rounded bg-success/15 px-0.5 text-success no-underline">{x.text}</ins>
                      : <del key={j} className="rounded bg-danger/10 px-0.5 text-danger">{x.text}</del>)}
                  </p>
                ))}
              </div>
              <p className="mt-6 border-t border-line pt-3 text-xs text-muted">Comparison covers the text. Formatting-only changes (bold, alignment) are not highlighted.</p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
