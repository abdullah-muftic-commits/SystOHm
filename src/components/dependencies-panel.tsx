'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Search, Ban, CheckCircle2, RotateCcw, X, ArrowRight, ArrowLeft } from 'lucide-react';
import { ActionButton, ActionForm, SubmitButton } from '@/components/ui-client';
import { Badge } from '@/components/ui';
import { addDependency, setDependencyStatus, removeDependency } from '@/app/(app)/resource-actions';
import { cn } from '@/lib/utils';

export type DepRow = { id: string; status: 'open' | 'blocked' | 'resolved'; note: string | null; direction: 'out' | 'in'; otherId: string; otherTitle: string; otherHref: string; otherCode: string | null };

/** "This depends on …" and "… depends on this", with status changes that notify the other side when blocked. */
export function DependenciesPanel({ id, canEdit, deps }: { id: string; canEdit: boolean; deps: DepRow[] }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ id: string; title: string; kind: string }[]>([]);
  const [picked, setPicked] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => {
    if (!q.trim()) { setRes([]); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=6`);
      if (r.ok) setRes((await r.json()).results.filter((x: { kind: string; id: string }) => ['task', 'project', 'deliverable', 'milestone', 'collab_request', 'document', 'decision'].includes(x.kind) && x.id !== id));
    }, 200);
    return () => clearTimeout(t);
  }, [q, id]);
  const out = deps.filter((d) => d.direction === 'out');
  const inc = deps.filter((d) => d.direction === 'in');
  const tone = { open: 'accent', blocked: 'danger', resolved: 'success' } as const;
  const Row = ({ d }: { d: DepRow }) => (
    <li className={cn('group rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2/60', d.status === 'resolved' && 'opacity-60')}>
      <div className="flex items-center gap-2">
        <Badge tone={tone[d.status]}>{d.status === 'open' ? 'Open' : d.status === 'blocked' ? 'Blocked' : 'Resolved'}</Badge>
        <Link href={d.otherHref} className="min-w-0 flex-1 truncate text-ink hover:text-primary">{d.otherCode ? <span className="mr-1 text-xs text-muted">{d.otherCode}</span> : null}{d.otherTitle}</Link>
        {canEdit && d.direction === 'out' && (
          <span className="flex opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
            {d.status !== 'blocked' && <ActionButton action={() => setDependencyStatus(d.id, 'blocked')} variant="ghost" size="xs" title="Mark as blocked and notify the owner"><Ban className="h-3.5 w-3.5" /></ActionButton>}
            {d.status !== 'resolved' && <ActionButton action={() => setDependencyStatus(d.id, 'resolved')} variant="ghost" size="xs" title="Mark as resolved"><CheckCircle2 className="h-3.5 w-3.5" /></ActionButton>}
            {d.status !== 'open' && <ActionButton action={() => setDependencyStatus(d.id, 'open')} variant="ghost" size="xs" title="Reopen"><RotateCcw className="h-3.5 w-3.5" /></ActionButton>}
            <ActionButton action={() => removeDependency(d.id)} variant="ghost" size="xs" confirm="Remove this dependency?" title="Remove"><X className="h-3.5 w-3.5" /></ActionButton>
          </span>
        )}
      </div>
      {d.note && <p className="ml-1 mt-0.5 text-xs text-muted">{d.note}</p>}
    </li>
  );
  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted"><ArrowRight className="h-3 w-3" />This depends on</div>
        {out.length ? <ul className="space-y-0.5">{out.map((d) => <Row key={d.id} d={d} />)}</ul> : <p className="px-2 text-sm text-muted">Nothing recorded.</p>}
      </div>
      {inc.length > 0 && (
        <div>
          <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted"><ArrowLeft className="h-3 w-3" />Waiting on this</div>
          <ul className="space-y-0.5">{inc.map((d) => <Row key={d.id} d={d} />)}</ul>
        </div>
      )}
      {canEdit && (
        <ActionForm action={addDependency.bind(null, id)} resetOnSuccess onSuccess={() => { setPicked(null); setQ(''); }} className="space-y-2 border-t border-line pt-3">
          <input type="hidden" name="to" value={picked?.id ?? ''} />
          {picked ? (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-2 py-1.5 text-sm"><span className="flex-1 truncate">{picked.title}</span>
              <button type="button" onClick={() => setPicked(null)} aria-label="Clear" className="text-muted hover:text-danger"><X className="h-3.5 w-3.5" /></button></div>
          ) : (
            <div className="relative">
              <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2"><Search className="h-3.5 w-3.5 text-muted" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add something this depends on…" aria-label="Find the item this depends on" className="h-8 flex-1 bg-transparent text-sm outline-none" /></div>
              {res.length > 0 && (
                <ul className="absolute z-20 mt-1 w-full rounded-xl border border-line bg-surface p-1 shadow-lift">
                  {res.map((r) => <li key={r.id}><button type="button" onClick={() => setPicked({ id: r.id, title: r.title })} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2"><span className="flex-1 truncate">{r.title}</span><span className="text-xs text-muted">{r.kind.replace('_', ' ')}</span></button></li>)}
                </ul>
              )}
            </div>
          )}
          {picked && <><input name="note" placeholder="Why? (optional)" maxLength={300} className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-sm outline-none focus:border-primary" />
            <div className="flex justify-end"><SubmitButton size="sm">Add dependency</SubmitButton></div></>}
        </ActionForm>
      )}
    </div>
  );
}
