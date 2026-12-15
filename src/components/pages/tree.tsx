'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

type Node = { id: string; title: string; icon: string | null; parentId: string | null; archived: boolean };

/** Collapsible tree of a workspace's pages. Only pages the viewer may open are passed in (row-level security). */
export function PageTree({ nodes, current, groupSlug }: { nodes: Node[]; current: string; groupSlug: string | null }) {
  const byParent = new Map<string | null, Node[]>();
  const ids = new Set(nodes.map((n) => n.id));
  // A page whose parent is hidden from this viewer is shown at the top level, without revealing the parent.
  for (const n of nodes) { const k = n.parentId && ids.has(n.parentId) ? n.parentId : null; byParent.set(k, [...(byParent.get(k) ?? []), n]); }
  const open0 = new Set<string>();
  for (let c: Node | undefined = nodes.find((n) => n.id === current); c?.parentId; c = nodes.find((n) => n.id === c!.parentId)) open0.add(c.parentId);
  const [open, setOpen] = useState(open0);
  const render = (parent: string | null, depth: number): React.ReactNode => (
    <ul className={cn(depth > 0 && 'ml-3 border-l border-line pl-1.5')}>
      {(byParent.get(parent) ?? []).filter((n) => !n.archived || n.id === current).map((n) => {
        const kids = byParent.get(n.id)?.length ?? 0;
        const isOpen = open.has(n.id);
        return (
          <li key={n.id}>
            <div className={cn('group flex items-center rounded-lg text-sm transition', n.id === current ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}>
              <button type="button" aria-label={isOpen ? `Collapse ${n.title}` : `Expand ${n.title}`} aria-expanded={isOpen} disabled={!kids}
                onClick={() => setOpen((s) => { const x = new Set(s); if (x.has(n.id)) x.delete(n.id); else x.add(n.id); return x; })}
                className={cn('grid h-7 w-5 place-items-center text-muted', !kids && 'invisible')}><ChevronRight className={cn('h-3.5 w-3.5 transition-transform', isOpen && 'rotate-90')} /></button>
              <Link href={`/pages/${n.id}`} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 pr-2"><span className="w-4 text-center text-xs">{n.icon ?? '📄'}</span><span className="truncate">{n.title}</span></Link>
            </div>
            {kids > 0 && isOpen && render(n.id, depth + 1)}
          </li>
        );
      })}
    </ul>
  );
  return (
    <nav aria-label="Pages in this workspace">
      <div className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{groupSlug ? <Link href={`/wg/${groupSlug}`} className="hover:text-ink">Workspace pages</Link> : 'Pages'}</div>
      {render(null, 0)}
    </nav>
  );
}
