'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Users, Boxes, KeyRound, Palette, ListTree, Mail, Database, LayoutTemplate, FileText, History, ScrollText } from 'lucide-react';
import { cn } from '@/lib/utils';

const ICONS = { overview: LayoutDashboard, users: Users, groups: Boxes, roles: KeyRound, appearance: Palette, content: ListTree, email: Mail, data: Database, templates: LayoutTemplate, pages: FileText, history: History, audit: ScrollText };
export type AdminSection = { key: keyof typeof ICONS; href: string; label: string; hint: string };

export function AdminNav({ sections }: { sections: AdminSection[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Administration" className="no-print -mx-1 flex gap-1 overflow-x-auto pb-1 lg:mx-0 lg:flex-col lg:overflow-visible">
      {sections.map((s) => {
        const Icon = ICONS[s.key];
        const active = s.href === '/admin' ? path === '/admin' : path.startsWith(s.href);
        return (
          <Link key={s.key} href={s.href} title={s.hint} aria-current={active ? 'page' : undefined}
            className={cn('group flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors',
              active ? 'bg-accent-soft font-medium text-accent shadow-[inset_2px_0_0_var(--accent)]' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}>
            <Icon className={cn('h-4 w-4 shrink-0 transition-transform', active ? 'text-accent' : 'text-muted')} />
            <span className="whitespace-nowrap">{s.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
