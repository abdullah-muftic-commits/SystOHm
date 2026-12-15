'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const LABELS: Record<string, string> = {
  overview: 'Overview', announcements: 'Announcements', discussions: 'Discussions', documents: 'Documents', repository: 'Repository', projects: 'Projects',
  tasks: 'Tasks', meetings: 'Meetings', deliverables: 'Deliverables', decisions: 'Decisions', members: 'Members', activity: 'Activity',
};

/** Identical navigation in every group workspace, so members learn it once. */
export function WgTabs({ slug, hidden, pages }: { slug: string; hidden: string[]; pages: { id: string; title: string; icon: string | null }[] }) {
  const path = usePathname();
  const items = Object.keys(LABELS).filter((k) => k === 'overview' || !hidden.includes(k));
  return (
    <nav className="relative -mb-px mt-5 flex gap-0.5 overflow-x-auto" aria-label="Workspace sections">
      {items.map((k) => {
        const href = k === 'overview' ? `/wg/${slug}` : `/wg/${slug}/${k}`;
        const active = k === 'overview' ? path === href : path.startsWith(href);
        return (
          <Link key={k} href={href} aria-current={active ? 'page' : undefined}
            className={cn('whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors', active ? 'border-accent font-medium text-ink' : 'border-transparent text-muted hover:border-line-strong hover:text-ink')}>
            {LABELS[k]}
          </Link>
        );
      })}
      {pages.map((p) => {
        const href = `/pages/${p.id}`;
        return <Link key={p.id} href={href} className="whitespace-nowrap border-b-2 border-transparent px-3 py-2.5 text-sm text-muted hover:text-ink">{p.icon} {p.title}</Link>;
      })}
    </nav>
  );
}
