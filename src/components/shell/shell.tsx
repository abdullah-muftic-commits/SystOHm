'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Bot, FileUp, House, Sparkles, MessagesSquare, Waypoints, CalendarDays, ListChecks, FolderOpen, Gavel, Flag, Network, Users, Radar, Settings, Bell, Search, Plus, Menu as MenuIcon, X, Moon, Sun, LogOut, UserRound, Shield, FileText, Upload, Megaphone, ChevronDown, Monitor, Award, Landmark, Sprout, Share2, Archive, Inbox, LayoutTemplate, Database, BookOpenText, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Avatar, Kbd } from '@/components/ui';
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui-client';
import { signOut, setTheme } from '@/app/(auth)/actions';
import { CommandPalette } from './command-palette';
import { useRealtime, useRealtimeStatus } from './realtime';
import { DemoSwitcher } from './demo-switcher';

type G = { id: string; slug: string; code: string; name: string; color: string; kind: string; mine: boolean; role: string | null; coord: boolean };
type Props = {
  children: React.ReactNode;
  user: { id: string; name: string; email: string; isGuest: boolean; isDemo: boolean; roleKeys: string[]; browserNotifications?: boolean };
  branding: { platformName: string; logoText: string; tagline: string; logoDataUrl?: string | null };
  navigation: string[];
  modules: Record<string, boolean>;
  archival: boolean;
  demoMode: boolean;
  counts: { notifications: number; mentions: number; requests: number };
  groups: G[];
  flags: { coordination: boolean; admin: boolean; outputs?: boolean; assistant?: boolean };
};

const NAV = [
  { key: 'home', href: '/', label: 'Home', icon: House },
  { key: 'catchup', href: '/catch-up', label: 'Catch up', icon: Sparkles },
  { key: 'inbox', href: '/inbox', label: 'Inbox', icon: Inbox, count: 'notifications' as const },
  { key: 'messages', href: '/messages', label: 'Messages', icon: MessagesSquare, module: 'messages' },
  { key: 'hub', href: '/hub', label: 'Cross-WG Hub', icon: Waypoints, module: 'hub', count: 'requests' as const },
  { key: 'calendar', href: '/calendar', label: 'Calendar', icon: CalendarDays, module: 'calendar' },
  { key: 'tasks', href: '/tasks', label: 'Tasks', icon: ListChecks, module: 'tasks' },
  { key: 'repository', href: '/repository', label: 'Repository', icon: FolderOpen, module: 'repository' },
  { key: 'decisions', href: '/decisions', label: 'Decisions', icon: Gavel, module: 'decisions' },
  { key: 'deliverables', href: '/deliverables', label: 'Work plan', icon: Flag, module: 'deliverables' },
  { key: 'maps', href: '/maps', label: 'Systems maps', icon: Network, module: 'maps' },
  { key: 'pages', href: '/pages', label: 'Pages', icon: LayoutTemplate, module: 'pages' },
  { key: 'databases', href: '/databases', label: 'Databases', icon: Database, module: 'databases' },
  { key: 'directory', href: '/people', label: 'People', icon: Users, module: 'directory' },
];

/** Institutional context shown in the top bar. Title and page are the official ones from the COST Action record. */
const ACTION = { code: 'CA25122', title: 'Systems Thinking for One Health implementation', short: 'SystOHm', url: 'https://www.cost.eu/actions/CA25122/' };

function groupIcon(kind: string) {
  return kind === 'committee' ? Landmark : kind === 'network' ? Sprout : null;
}

export function Shell({ children, user, branding, navigation, modules, archival, demoMode, counts: initialCounts, groups, flags }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [counts, setCounts] = useState(initialCounts);
  const [, start] = useTransition();
  const live = useRealtimeStatus();
  const gPending = useRef(0);

  useEffect(() => setCounts(initialCounts), [initialCounts]);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return; // handled by a focused tool (for example the page editor)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); }
      const typing = !!(e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]');
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); setPalette(true); return; }
      if (e.key === '?') { e.preventDefault(); router.push('/help#shortcuts'); return; }
      // "g" then a letter: go to a section (Gmail/Linear style).
      if (gPending.current && Date.now() - gPending.current < 1200) {
        const dest: Record<string, string> = { h: '/', i: '/inbox', m: '/messages', t: '/tasks', c: '/calendar', r: '/repository', d: '/decisions', u: '/catch-up', x: '/hub', p: '/people', s: '/search' };
        gPending.current = 0;
        if (dest[e.key]) { e.preventDefault(); router.push(dest[e.key]); }
        return;
      }
      if (e.key === 'g') gPending.current = Date.now();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  useRealtime((e) => {
    if (e.t === 'notification' && e.u === user.id) {
      setCounts((c) => ({ ...c, notifications: c.notifications + 1 }));
      router.refresh();
      // Optional desktop notification (Settings → Notifications), only while the tab is in the background.
      if (user.browserNotifications && typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState === 'hidden') {
        fetch('/api/notifications/latest').then((r) => (r.ok ? r.json() : null)).then((n: { id: string; title: string; body: string | null; link: string | null } | null) => {
          if (!n) return;
          const note = new Notification(n.title, { body: n.body ?? undefined, tag: n.id });
          note.onclick = () => { window.focus(); router.push(`/inbox/open/${n.id}`); note.close(); };
        }).catch(() => {});
      }
    }
  }, [user.id]);

  // Administrator-defined order; Home and Inbox are always present.
  const navOrder = ['home', ...navigation.filter((k) => k !== 'home')];
  if (!navOrder.includes('inbox')) navOrder.splice(Math.min(2, navOrder.length), 0, 'inbox');
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(href + '/'));
  const myGroups = groups.filter((g) => g.mine || g.coord);
  const otherGroups = groups.filter((g) => !g.mine && !g.coord && g.kind === 'wg');

  const navigationItems = NAV.filter(n => navOrder.includes(n.key) && (!n.module || modules[n.module] !== false))
    .sort((a, b) => navOrder.indexOf(a.key) - navOrder.indexOf(b.key));
  const everyday = new Set(['home', 'inbox', 'messages', 'tasks', 'calendar', 'repository']);
  const primary = navigationItems.filter(n => everyday.has(n.key));
  const more = navigationItems.filter(n => !everyday.has(n.key));
  const navItem = (n: typeof NAV[number]) => (
    <NavItem key={n.key} href={n.href} label={n.label} icon={n.icon} active={isActive(n.href)} count={n.count ? counts[n.count] : 0} />
  );

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col">
      <div className="flex h-14 items-center border-b border-line px-4">
        <Link href="/" className="flex items-center gap-2.5">
          {branding.logoDataUrl
            ? <img src={branding.logoDataUrl} alt="" className="h-8 w-8 object-cover" />
            : <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary font-display text-lg text-primary-fg">{branding.logoText}</span>}
          <span className="leading-tight">
            <span className="block font-display text-[1.1rem] text-ink">{branding.platformName}</span>
            <span className="block font-mono text-[10px] tracking-[0.06em] text-muted">{ACTION.code} · {ACTION.short.toUpperCase()}</span>
          </span>
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-4 pt-3">
        {user.isGuest ? (
          <ul className="space-y-0.5">
            <NavItem href="/guest" label="Shared with me" icon={Share2} active={isActive('/guest')} />
            <NavItem href="/inbox" label="Inbox" icon={Inbox} active={isActive('/inbox')} count={counts.notifications} />
          </ul>
        ) : (
          <>
            <ul className="space-y-1">{primary.map(navItem)}</ul>
            {flags.coordination && modules.coordination !== false && <NavItem href="/coordination" label="Coordination centre" icon={Radar} active={isActive('/coordination')} />}
            <div className="eyebrow mb-2 mt-6 px-2">My groups</div>
            <ul className="space-y-0.5">
              {myGroups.length === 0 && <li className="px-2 text-xs text-muted">You are not in a group yet.</li>}
              {myGroups.map((g) => <GroupItem key={g.id} g={g} active={pathname.startsWith(`/wg/${g.slug}`)} />)}
            </ul>
            {otherGroups.length > 0 && (
              <details className="mt-3 group/d">
                <summary className="eyebrow flex cursor-pointer list-none items-center gap-1 px-2 hover:text-ink">
                  <ChevronDown className="h-3 w-3 transition group-open/d:rotate-180" /> Other Working Groups
                </summary>
                <ul className="mt-1 space-y-0.5">{otherGroups.map((g) => <GroupItem key={g.id} g={g} active={pathname.startsWith(`/wg/${g.slug}`)} />)}</ul>
              </details>
            )}
            {more.length > 0 && (
              <details className="group/more mt-5 border-t border-line pt-3" open={more.some(n => isActive(n.href)) || counts.requests > 0}>
                <summary className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-2 text-sm font-medium hover:bg-surface-2">
                  More tools <ChevronDown className="h-4 w-4 group-open/more:rotate-180" />
                </summary>
                <ul>{more.map(navItem)}</ul>
              </details>
            )}
            {(flags.outputs || flags.assistant || modules.contributions !== false) && (
              <ul className="mt-3 space-y-0.5 border-t border-line pt-3">
                {flags.assistant && <NavItem href="/assistant" label="Assistant" icon={Bot} active={isActive('/assistant')} />}
                {flags.outputs && <NavItem href="/outputs" label="Public outputs" icon={FileUp} active={isActive('/outputs')} />}
                {modules.contributions !== false && <NavItem href="/contributions" label="My contributions" icon={Award} active={isActive('/contributions')} />}
              </ul>
            )}
          </>
        )}
      </div>

      <div className="border-t border-line px-3 py-3">
        {flags.admin && <NavItem href="/admin" label="Administration" icon={Shield} active={isActive('/admin')} />}
        <div className="mt-1 flex items-center gap-2 px-2 font-mono text-[10.5px] text-muted">
          <span className={cn('h-1.5 w-1.5', live ? 'bg-success animate-breathe' : 'bg-muted')} />
          {live ? 'Live updates on' : 'Reconnecting…'}
        </div>
      </div>
    </nav>
  );

  return (
    <div className="min-h-dvh bg-bg">
      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-line bg-surface lg:block">{sidebar}</aside>
      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-[2px] animate-fade-in" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[84vw] max-w-[300px] border-r border-line bg-bg animate-slide-in-right">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-3.5 p-1.5 text-muted hover:bg-surface-2" aria-label="Close navigation"><X className="h-5 w-5" /></button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg px-3 sm:px-5 no-print">
          <button onClick={() => setOpen(true)} className="p-2 text-ink-2 hover:bg-surface-2 lg:hidden" aria-label="Open navigation"><MenuIcon className="h-5 w-5" /></button>
          {/* Institutional context: Action code, official title and funding line. */}
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <a href={ACTION.url} target="_blank" rel="noopener noreferrer" title={`COST Action ${ACTION.code} — official page`}
              className="hidden shrink-0 border border-cobalt/35 bg-cobalt-soft px-1.5 py-0.5 font-mono text-[11px] font-medium tracking-[0.06em] text-cobalt transition-colors hover:border-cobalt sm:inline-block">{ACTION.code}</a>
            <div className="hidden min-w-0 flex-col justify-center md:flex">
              <span className="hidden truncate font-display text-[1rem] leading-tight text-ink xl:block" title={`${ACTION.title} (${ACTION.short})`}>{ACTION.title}</span>
              <span className="hidden xl:inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-2 text-[10.5px] leading-[1.1rem] text-muted xl:mt-1" title="Funded by COST (European Cooperation in Science and Technology) under Horizon Europe">
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-cobalt" />Supported by COST · Horizon Europe
              </span>
            </div>
          </div>
          <button aria-keyshortcuts="Control+K" onClick={() => setPalette(true)}
            className="group flex h-9 w-9 rounded-lg shrink-0 items-center justify-center gap-2 border border-line bg-surface text-sm text-muted transition-colors duration-200 hover:border-line-strong hover:text-ink sm:w-56 sm:justify-start sm:px-2.5">
            <Search className="h-4 w-4" aria-hidden />
            <span className="sr-only min-w-0 flex-1 truncate whitespace-nowrap text-left sm:not-sr-only">Search<span className="hidden 2xl:inline"> or jump to</span>…</span>
            <span aria-hidden className="hidden gap-1 sm:flex"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
          </button>
          <div className="flex shrink-0 items-center gap-1.5">
            <a href={ACTION.url} target="_blank" rel="noopener noreferrer" title="The Memorandum of Understanding is published on the official COST Action page"
              className="hidden h-9 items-center gap-1.5 rounded-lg border border-primary px-2.5 text-[13px] font-medium text-primary transition-colors duration-200 hover:bg-primary hover:text-primary-fg md:inline-flex">
              <BookOpenText className="h-3.5 w-3.5" /><span className="2xl:hidden">MoU</span><span className="hidden 2xl:inline">Memorandum of Understanding</span><ExternalLink className="h-3 w-3 opacity-60" />
            </a>
            {!user.isGuest && !archival && (
              <Menu trigger={<button className="flex h-9 items-center gap-1.5 rounded-lg border border-primary bg-primary px-3 text-[13px] font-medium text-primary-fg transition-colors duration-200 hover:bg-primary-hover"><Plus className="h-4 w-4" aria-hidden /><span className="sr-only sm:not-sr-only">New</span></button>}>
                <MenuLabel>Create</MenuLabel>
                <MenuItem icon={<FileText />} onSelect={() => router.push('/docs/new')}>Document</MenuItem>
                <MenuItem icon={<Upload />} onSelect={() => router.push('/repository?upload=1')}>Upload files</MenuItem>
                <MenuItem icon={<ListChecks />} onSelect={() => router.push('/tasks?new=1')}>Task</MenuItem>
                <MenuItem icon={<CalendarDays />} onSelect={() => router.push('/calendar/new')}>Meeting</MenuItem>
                <MenuItem icon={<Waypoints />} onSelect={() => router.push('/hub/requests/new')}>Collaboration request</MenuItem>
                <MenuItem icon={<Gavel />} onSelect={() => router.push('/decisions/new')}>Decision record</MenuItem>
                <MenuItem icon={<Network />} onSelect={() => router.push('/maps/new')}>Systems map</MenuItem>
                <MenuItem icon={<LayoutTemplate />} onSelect={() => router.push('/pages?new=1')}>Page</MenuItem>
                <MenuItem icon={<Database />} onSelect={() => router.push('/databases?new=1')}>Database</MenuItem>
                <MenuItem icon={<Megaphone />} onSelect={() => router.push('/announcements/new')}>Announcement</MenuItem>
                <MenuItem icon={<MessagesSquare />} onSelect={() => router.push('/messages?new=dm')}>Direct message</MenuItem>
              </Menu>
            )}
            <Link href="/inbox" className="relative p-2 text-ink-2 transition-colors hover:bg-surface-2">
              <Bell className="h-[18px] w-[18px]" aria-hidden /><span className="sr-only">Notifications</span>
              {counts.notifications > 0 && <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center bg-accent px-1 font-mono text-[10px] font-medium text-white animate-pop">{counts.notifications > 99 ? '99+' : counts.notifications}<span className="sr-only"> unread</span></span>}
            </Link>
            {demoMode && user.isDemo && <DemoSwitcher currentId={user.id} />}
            <Menu trigger={<button className="rounded-full p-0.5 transition hover:ring-2 hover:ring-line" aria-label={`Account menu, ${user.name}`}><Avatar id={user.id} name={user.name} size={30} decorative /></button>}>
              <div className="px-2.5 pb-2 pt-1.5">
                <div className="text-sm font-medium text-ink">{user.name}</div>
                <div className="truncate text-xs text-muted">{user.email}</div>
              </div>
              <MenuSeparator />
              <MenuItem icon={<UserRound />} onSelect={() => router.push(`/people/${user.id}`)}>My profile</MenuItem>
              <MenuItem icon={<Settings />} onSelect={() => router.push('/settings')}>Settings & notifications</MenuItem>
              <MenuSeparator />
              <MenuLabel>Appearance</MenuLabel>
              {(['light', 'dark', 'system'] as const).map((t) => (
                <MenuItem key={t} icon={t === 'light' ? <Sun /> : t === 'dark' ? <Moon /> : <Monitor />} onSelect={() => {
                  const d = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
                  document.documentElement.classList.toggle('dark', d);
                  start(() => setTheme(t));
                }}>{t[0].toUpperCase() + t.slice(1)}</MenuItem>
              ))}
              <MenuSeparator />
              <MenuItem icon={<LogOut />} onSelect={() => start(() => signOut())}>Sign out</MenuItem>
            </Menu>
          </div>
        </header>

        {archival && (
          <div className="flex items-center gap-2 border-b border-ochre/30 bg-ochre-soft px-5 py-2 font-mono text-xs text-ochre">
            <Archive className="h-4 w-4" /> The platform is in read-only archival mode. Content can be viewed and exported but not changed.
          </div>
        )}
        <main id="main" className="mx-auto w-full max-w-[1320px] px-4 pb-24 pt-6 sm:px-6 lg:px-10 lg:pt-8">{children}</main>
      </div>

      {/* Mobile bottom bar */}
      {!user.isGuest && (
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] lg:hidden no-print" aria-label="Quick">
          {[{ href: '/', icon: House, label: 'Home' }, { href: '/messages', icon: MessagesSquare, label: 'Messages' }, { href: '/tasks', icon: ListChecks, label: 'Tasks' }, { href: '/calendar', icon: CalendarDays, label: 'Calendar' }, { href: '/inbox', icon: Bell, label: 'Inbox' }].map((i) => (
            <Link key={i.href} href={i.href} className={cn('flex flex-col items-center gap-0.5 border-t-2 py-2 text-[10px]', isActive(i.href) ? 'border-primary text-primary' : 'border-transparent text-muted')}>
              <i.icon className="h-5 w-5" />{i.label}
            </Link>
          ))}
        </nav>
      )}
      <CommandPalette open={palette} onOpenChange={setPalette} isGuest={user.isGuest} groups={groups.filter((g) => g.mine || g.coord || g.kind === 'wg')} />
    </div>
  );
}

function NavItem({ href, label, icon: Icon, active, count }: { href: string; label: string; icon: React.ComponentType<{ className?: string }>; active: boolean; count?: number }) {
  return (
    <li>
      <Link href={href} aria-current={active ? 'page' : undefined}
        className={cn('group relative flex items-center gap-3 rounded-sm px-2.5 py-[6px] text-[0.875rem] transition-colors duration-200',
          active ? 'bg-surface-2 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}>
        <span aria-hidden className={cn('absolute inset-y-1 left-0 w-[3px] bg-primary transition-transform duration-200', active ? 'scale-y-100' : 'scale-y-0')} />
        <Icon className={cn('h-4 w-4 shrink-0 transition-colors', active ? 'text-primary' : 'text-muted group-hover:text-ink-2')} />
        <span className="flex-1 truncate">{label}</span>
        {count ? <span className="bg-accent px-1.5 font-mono text-[10px] font-medium leading-4 text-white">{count}</span> : null}
      </Link>
    </li>
  );
}

function GroupItem({ g, active }: { g: G; active: boolean }) {
  const Icon = groupIcon(g.kind);
  return (
    <li>
      <Link href={`/wg/${g.slug}`} aria-current={active ? 'page' : undefined}
        className={cn('group flex items-center gap-2.5 rounded-sm px-2.5 py-[6px] text-sm transition-colors duration-200', active ? 'bg-surface-2 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}>
        <span className="flex h-5 w-9 shrink-0 items-center justify-center border font-mono text-[10px] font-medium tracking-[0.04em]"
          style={{ background: `color-mix(in oklab, ${g.color} 8%, var(--surface))`, borderColor: `color-mix(in oklab, ${g.color} 35%, var(--border))`, color: `color-mix(in oklab, ${g.color} 75%, var(--text))` }}>
          {Icon ? <Icon className="h-3.5 w-3.5" /> : g.code}
        </span>
        <span className="min-w-0 flex-1 truncate" title={g.name}>{g.kind === 'wg' ? g.name.split(/[&,]/)[0].trim() : g.name}</span>
        {g.role && g.role !== 'member' && <span className="font-mono text-[10px] text-muted">{g.role === 'leader' ? 'Lead' : g.role === 'co_leader' ? 'Co-lead' : 'Obs.'}</span>}
        {!g.mine && g.coord && <span className="text-[10px] text-muted">Coord.</span>}
      </Link>
    </li>
  );
}
