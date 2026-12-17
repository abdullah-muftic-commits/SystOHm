'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog as D } from 'radix-ui';
import { Search, ArrowRight, FileText, Users, CornerDownLeft } from 'lucide-react';
import { cn, KIND_LABEL } from '@/lib/utils';

type Result = { id: string; kind: string; title: string; href: string; snippet?: string | null; group?: string | null; color?: string | null };
type G = { slug: string; code: string; name: string; color: string };

const QUICK = [
  { label: 'Home', href: '/' }, { label: 'Catch up', href: '/catch-up' }, { label: 'Inbox', href: '/inbox' }, { label: 'Messages', href: '/messages' },
  { label: 'Cross-WG Hub', href: '/hub' }, { label: 'My tasks', href: '/tasks' }, { label: 'Calendar', href: '/calendar' }, { label: 'Repository', href: '/repository' },
  { label: 'Decision register', href: '/decisions' }, { label: 'Work plan & deliverables', href: '/deliverables' }, { label: 'Systems maps', href: '/maps' },
  { label: 'People directory', href: '/people' }, { label: 'Coordination centre', href: '/coordination' }, { label: 'Settings', href: '/settings' },
  { label: 'New document', href: '/docs/new' }, { label: 'New meeting', href: '/calendar/new' }, { label: 'New collaboration request', href: '/hub/requests/new' },
  { label: 'Pages', href: '/pages' }, { label: 'Databases', href: '/databases' }, { label: 'My contributions', href: '/contributions' },
  { label: 'Advanced search', href: '/search' },
];

export function CommandPalette({ open, onOpenChange, isGuest, groups }: { open: boolean; onOpenChange: (o: boolean) => void; isGuest: boolean; groups: G[] }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(false);
  const [idx, setIdx] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (!open) { setQ(''); setResults([]); setIdx(0); } }, [open]);
  useEffect(() => {
    if (!q.trim()) { setResults([]); return; }
    const ctrl = new AbortController();
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=12`, { signal: ctrl.signal });
        if (r.ok) setResults((await r.json()).results);
      } catch {} finally { setLoading(false); }
    }, 160);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);

  const items = useMemo(() => {
    const ql = q.toLowerCase();
    const nav = isGuest ? [] : [...QUICK, ...groups.map((g) => ({ label: `${g.code} — ${g.name}`, href: `/wg/${g.slug}` }))]
      .filter((x) => !ql || x.label.toLowerCase().includes(ql)).slice(0, q ? 5 : 9)
      .map((x) => ({ type: 'nav' as const, label: x.label, href: x.href }));
    const res = results.map((r) => ({ type: 'result' as const, label: r.title, href: r.href, r }));
    const all = [...res, ...nav];
    if (q.trim()) all.push({ type: 'nav', label: `Search everything for “${q}”`, href: `/search?q=${encodeURIComponent(q)}` });
    return all;
  }, [q, results, groups, isGuest]);

  useEffect(() => setIdx(0), [items.length]);
  const go = (href: string) => { onOpenChange(false); router.push(href); };

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-[var(--overlay)] backdrop-blur-[2px] animate-fade-in" />
        <D.Content className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-1.5rem)] max-w-2xl -translate-x-1/2 overflow-hidden rounded-2xl border border-line bg-surface shadow-lift animate-pop"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(items.length - 1, i + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
            if (e.key === 'Enter' && items[idx]) { e.preventDefault(); go(items[idx].href); }
          }}>
          <D.Title className="sr-only">Search and command palette</D.Title>
          <D.Description className="sr-only">Type to search documents, files, discussions, tasks, people and more.</D.Description>
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search className="h-5 w-5 text-muted" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search documents, people, tasks, decisions…"
              className="h-14 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted" aria-label="Search" role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={`pi-${idx}`} />
            {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-muted border-t-transparent" />}
          </div>
          <div ref={listRef} id="palette-list" role="listbox" className="max-h-[56vh] overflow-y-auto p-2">
            {items.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">No matches.</p>}
            {items.map((it, i) => (
              <button key={it.href + i} id={`pi-${i}`} role="option" aria-selected={i === idx} onMouseEnter={() => setIdx(i)} onClick={() => go(it.href)}
                className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors', i === idx ? 'bg-primary-soft' : 'hover:bg-surface-2')}>
                {it.type === 'result' ? (
                  <>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted">{it.r.kind === 'person' ? <Users className="h-4 w-4" /> : <FileText className="h-4 w-4" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">{it.label}</span>
                      <span className="block truncate text-xs text-muted">
                        {it.r.kind === 'person' ? 'Person' : it.r.kind === 'message' ? 'Message' : KIND_LABEL[it.r.kind] ?? it.r.kind}{it.r.group ? ` · ${it.r.group}` : ''}
                        {it.r.snippet ? <> · <span dangerouslySetInnerHTML={{ __html: it.r.snippet }} /></> : null}
                      </span>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted"><ArrowRight className="h-4 w-4" /></span>
                    <span className="flex-1 text-ink-2">{it.label}</span>
                  </>
                )}
                {i === idx && <CornerDownLeft className="h-3.5 w-3.5 text-muted" />}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-4 border-t border-line bg-surface-2/60 px-4 py-2 text-[11px] text-muted">
            <span>↑↓ to move</span><span>Enter to open</span><span>Esc to close</span>
            <span className="ml-auto">Results respect your permissions</span>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
