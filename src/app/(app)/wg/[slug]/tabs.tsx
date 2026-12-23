'use client';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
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
  const links = [
    ...items.map(k => ({ key: k, label: LABELS[k], href: k === 'overview' ? '/wg/' + slug : '/wg/' + slug + '/' + k })),
    ...pages.map(p => ({ key: p.id, label: [p.icon, p.title].filter(Boolean).join(' '), href: '/pages/' + p.id })),
  ];
  const main = ['overview', 'discussions', 'documents', 'tasks'];
  const extra = links.filter(l => !main.includes(l.key));
  const active = extra.find(l => path === l.href);
  return (
    <nav className="relative -mb-px flex flex-wrap items-center sm:gap-1" aria-label="Workspace sections">
      {main.map(key => links.find(l => l.key === key)).map(l => l && (
        <Link key={l.key} href={l.href} aria-current={path === l.href ? 'page' : undefined}
          className={cn('border-b-[3px] px-1 py-4 text-sm sm:px-3 sm:text-[15px]', path === l.href ? 'border-ink font-semibold text-ink' : 'border-transparent text-muted hover:text-ink')}>
          {l.label}
        </Link>
      ))}
      {extra.length > 0 && <details key={path} className="group">
        <summary className={cn('flex cursor-pointer list-none items-center gap-1 border-b-[3px] px-1 py-4 text-sm transition-colors sm:px-3 sm:text-[15px] [&::-webkit-details-marker]:hidden', active ? 'border-ink font-semibold text-ink' : 'border-transparent text-muted hover:text-ink')}>
          {active?.label ?? 'More'}<ChevronDown className="h-3.5 w-3.5 transition-transform duration-150 group-open:rotate-180" aria-hidden />
        </summary>
        <div className="absolute left-0 z-20 mt-1 grid max-h-[55vh] w-[min(34rem,88vw)] grid-cols-2 gap-1 overflow-auto border border-line-strong bg-surface p-2 shadow-lg sm:grid-cols-3">
          {extra.map(l => <Link key={l.key} href={l.href} aria-current={path === l.href ? 'page' : undefined} className="rounded-lg p-2 text-sm hover:bg-surface-2" onClick={e => e.currentTarget.closest('details')?.removeAttribute('open')}>{l.label}</Link>)}
        </div>
      </details>}
    </nav>
  );
}
