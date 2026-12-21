'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { GitFork, FilePlus2, History, CircleHelp, FileText as PageIcon, Bot, FileUp, House, Sparkles, MessagesSquare, Waypoints, CalendarDays, ListChecks, FolderOpen, Gavel, Flag, Network, Users, Radar, Settings, Bell, Search, Plus, Menu as MenuIcon, X, Moon, Sun, LogOut, UserRound, Shield, FileText, Upload, Megaphone, ChevronDown, Monitor, Award, Landmark, Sprout, Share2, Archive, Inbox, LayoutTemplate, Database, BookOpenText, ExternalLink } from 'lucide-react';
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
  const [tabTitle, setTabTitle] = useState('');
  // The tab strip shows the open page's title, as Obsidian does for the open note.
  useEffect(() => {
    const read = () => {
      const t = document.title.replace(/\s*·\s*[^·]*$/, '');
      // Pages without their own title fall back to their heading.
      setTabTitle(t && t !== branding.platformName ? t : document.querySelector('main h1')?.textContent?.trim() || branding.platformName);
    };
    read();
    const el = document.querySelector('title');
    const mo = el ? new MutationObserver(read) : null;
    if (el && mo) mo.observe(el, { childList: true, characterData: true, subtree: true });
    const later = setTimeout(read, 300);
    return () => { mo?.disconnect(); clearTimeout(later); };
  }, [pathname, branding.platformName]);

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
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
        <Link href="/" className="flex min-w-0 items-center gap-2 rounded-sm px-1 py-0.5 hover:bg-surface-2">
          {branding.logoDataUrl
            ? <img src={branding.logoDataUrl} alt="" className="h-5 w-5 rounded-sm object-cover" />
            : <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-primary text-[11px] font-bold text-primary-fg">{branding.logoText}</span>}
          <span className="truncate text-[13px] font-semibold text-ink">{branding.platformName}</span>
        </Link>
        <span className="ml-auto font-mono text-[10.5px] text-muted">{ACTION.code}</span>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-4 pt-2">
        {user.isGuest ? (
          <ul className="space-y-px">
            <NavItem href="/guest" label="Shared with me" icon={Share2} active={isActive('/guest')} />
            <NavItem href="/inbox" label="Inbox" icon={Inbox} active={isActive('/inbox')} count={counts.notifications} />
          </ul>
        ) : (
          <>
            <ul className="space-y-px">{primary.map(navItem)}</ul>
            {flags.coordination && modules.coordination !== false && <ul className="mt-px"><NavItem href="/coordination" label="Coordination centre" icon={Radar} active={isActive('/coordination')} /></ul>}
            {more.length > 0 && (
              <details className="group/more mt-3" open>
                <summary className="flex h-7 cursor-pointer list-none items-center gap-1 rounded-sm px-1.5 text-[12px] font-semibold text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                  <ChevronDown className="h-3.5 w-3.5 -rotate-90 transition-transform group-open/more:rotate-0" /> Workspace
                </summary>
                <ul className="space-y-px">{more.map(navItem)}</ul>
              </details>
            )}
            <details className="group/g mt-3" open>
              <summary className="flex h-7 cursor-pointer list-none items-center gap-1 rounded-sm px-1.5 text-[12px] font-semibold text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                <ChevronDown className="h-3.5 w-3.5 -rotate-90 transition-transform group-open/g:rotate-0" /> My groups
              </summary>
              <ul className="space-y-px">
                {myGroups.length === 0 && <li className="px-2 text-xs text-muted">You are not in a group yet.</li>}
                {myGroups.map((g) => <GroupItem key={g.id} g={g} active={pathname.startsWith(`/wg/${g.slug}`)} />)}
              </ul>
            </details>
            {otherGroups.length > 0 && (
              <details className="group/d mt-3">
                <summary className="flex h-7 cursor-pointer list-none items-center gap-1 rounded-sm px-1.5 text-[12px] font-semibold text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                  <ChevronDown className="h-3.5 w-3.5 -rotate-90 transition-transform group-open/d:rotate-0" /> Other Working Groups
                </summary>
                <ul className="space-y-px">{otherGroups.map((g) => <GroupItem key={g.id} g={g} active={pathname.startsWith(`/wg/${g.slug}`)} />)}</ul>
              </details>
            )}
            {(flags.outputs || flags.assistant || modules.contributions !== false) && (
              <ul className="mt-3 space-y-px border-t border-line pt-3">
                {flags.assistant && <NavItem href="/assistant" label="Assistant" icon={Bot} active={isActive('/assistant')} />}
                {flags.outputs && <NavItem href="/outputs" label="Public outputs" icon={FileUp} active={isActive('/outputs')} />}
                {modules.contributions !== false && <NavItem href="/contributions" label="My contributions" icon={Award} active={isActive('/contributions')} />}
              </ul>
            )}
          </>
        )}
      </div>

      {flags.admin && <div className="shrink-0 border-t border-line px-2 py-2">
        <ul><NavItem href="/admin" label="Administration" icon={Shield} active={isActive('/admin')} /></ul>
      </div>}
    </nav>
  );

  // Ribbon: Obsidian's narrow strip of quick actions on the far left.
  const ribbon: { label: string; icon: React.ComponentType<{ className?: string }>; href?: string; onClick?: () => void }[] = user.isGuest ? [] : [
    { label: 'Search or jump to (Ctrl+K)', icon: Search, onClick: () => setPalette(true) },
    { label: 'Systems maps', icon: GitFork, href: '/maps' },
    ...(!archival ? [{ label: 'New document', icon: FilePlus2, href: '/docs/new' }] : []),
    { label: 'Calendar', icon: CalendarDays, href: '/calendar' },
    { label: 'Catch up', icon: History, href: '/catch-up' },
    { label: 'Cross-WG Hub', icon: Waypoints, href: '/hub' },
  ];
  const activeNav = NAV.find((n) => isActive(n.href));
  const TabIcon = activeNav?.icon ?? PageIcon;

  return (
    <div className="min-h-dvh bg-bg">
      {/* Ribbon */}
      <div className="no-print fixed inset-y-0 left-0 z-30 hidden w-11 flex-col items-center gap-1 border-r border-line bg-chrome py-2 lg:flex" role="toolbar" aria-label="Quick actions" aria-orientation="vertical">
        {ribbon.map((r) => {
          const cls = 'grid h-8 w-8 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-ink [&_svg]:h-[18px] [&_svg]:w-[18px]';
          return r.href
            ? <Link key={r.label} href={r.href} className={cn(cls, isActive(r.href) && 'text-ink')} title={r.label} aria-label={r.label}><r.icon /></Link>
            : <button key={r.label} type="button" onClick={r.onClick} className={cls} title={r.label} aria-label={r.label}><r.icon /></button>;
        })}
        <div className="mt-auto flex flex-col items-center gap-1">
          <Link href="/help" className="grid h-8 w-8 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-ink [&_svg]:h-[18px] [&_svg]:w-[18px]" title="Help" aria-label="Help"><CircleHelp /></Link>
          <Link href="/settings" className="grid h-8 w-8 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-ink [&_svg]:h-[18px] [&_svg]:w-[18px]" title="Settings" aria-label="Settings"><Settings /></Link>
        </div>
      </div>
      {/* Desktop sidebar (explorer) */}
      <aside className="no-print fixed inset-y-0 left-11 z-30 hidden w-[240px] border-r border-line bg-chrome lg:block">{sidebar}</aside>
      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-[var(--overlay)] animate-fade-in" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[84vw] max-w-[300px] border-r border-line bg-chrome animate-slide-in-right">
            <button onClick={() => setOpen(false)} className="absolute right-2 top-2 rounded-sm p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Close navigation"><X className="h-4 w-4" /></button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="lg:pl-[284px]">
        {/* Tab strip: the open page as the active tab, actions on the right. */}
        <header className="sticky top-0 z-20 flex h-10 items-end gap-2 border-b border-line bg-chrome px-2 no-print">
          <button onClick={() => setOpen(true)} className="mb-1 rounded-sm p-1.5 text-muted hover:bg-surface-2 hover:text-ink lg:hidden" aria-label="Open navigation"><MenuIcon className="h-[18px] w-[18px]" /></button>
          <div className="relative -mb-px flex h-[34px] min-w-0 max-w-[22rem] items-center gap-2 rounded-t-md border border-b-0 border-line bg-bg px-3 text-[13px] text-ink" title={tabTitle}>
            <TabIcon className="h-3.5 w-3.5 shrink-0 text-muted" />
            <span className="truncate">{tabTitle}</span>
          </div>
          <div className="mb-1 ml-auto flex shrink-0 items-center gap-1 self-center">
            <button aria-keyshortcuts="Control+K" onClick={() => setPalette(true)}
              className="flex h-7 w-7 items-center justify-center gap-2 rounded-sm text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-ink sm:w-52 sm:justify-start sm:border sm:border-line sm:bg-bg sm:px-2">
              <Search className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="sr-only min-w-0 flex-1 truncate whitespace-nowrap text-left sm:not-sr-only">Search…</span>
              <span aria-hidden className="hidden gap-1 sm:flex"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
            </button>
            {!user.isGuest && !archival && (
              <Menu trigger={<button className="flex h-7 items-center gap-1 rounded-sm bg-primary px-2.5 text-[13px] font-medium text-primary-fg transition-colors hover:bg-primary-hover"><Plus className="h-4 w-4" aria-hidden /><span className="sr-only sm:not-sr-only">New</span></button>}>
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
            <Link href="/inbox" className="relative rounded-sm p-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-ink">
              <Bell className="h-[18px] w-[18px]" aria-hidden /><span className="sr-only">Notifications</span>
              {counts.notifications > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-medium text-primary-fg">{counts.notifications > 99 ? '99+' : counts.notifications}<span className="sr-only"> unread</span></span>}
            </Link>
            {demoMode && user.isDemo && <DemoSwitcher currentId={user.id} />}
            <Menu trigger={<button className="ml-0.5 rounded-full transition hover:ring-2 hover:ring-line" aria-label={`Account menu, ${user.name}`}><Avatar id={user.id} name={user.name} size={26} decorative /></button>}>
              <div className="px-2.5 pb-2 pt-1.5">
                <div className="text-sm font-medium text-ink">{user.name}</div>
                <div className="truncate text-xs text-muted">{user.email}</div>
              </div>
              <MenuSeparator />
              <MenuItem icon={<UserRound />} onSelect={() => router.push(`/people/${user.id}`)}>My profile</MenuItem>
              <MenuItem icon={<Settings />} onSelect={() => router.push('/settings')}>Settings & notifications</MenuItem>
              <MenuSeparator />
              <MenuLabel>Appearance</MenuLabel>
              {(['dark', 'light', 'system'] as const).map((t) => (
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
          <div className="flex items-center gap-2 border-b border-ochre/30 bg-ochre-soft px-5 py-2 text-xs text-ochre">
            <Archive className="h-4 w-4" /> The platform is in read-only archival mode. Content can be viewed and exported but not changed.
          </div>
        )}
        <main id="main" className="mx-auto w-full max-w-[1320px] px-4 pb-24 pt-6 sm:px-6 lg:px-10 lg:pt-8">{children}</main>
      </div>

      {/* Status bar (bottom right), with the Action's institutional context. */}
      <footer className="no-print fixed bottom-0 right-0 z-20 hidden max-w-[calc(100vw-300px)] items-center gap-3 overflow-hidden whitespace-nowrap rounded-tl-md border-l border-t border-line bg-chrome px-3 py-1 text-[11.5px] text-muted lg:flex">
        <span className="flex items-center gap-1.5"><span className={cn('h-1.5 w-1.5 rounded-full', live ? 'bg-success' : 'bg-muted')} />{live ? 'Live' : 'Reconnecting…'}</span>
        <a href={ACTION.url} target="_blank" rel="noopener noreferrer" className="font-mono hover:text-ink" title={`COST Action ${ACTION.code}, official page`}>{ACTION.code}</a>
        <span className="hidden truncate xl:inline" title={`${ACTION.title} (${ACTION.short})`}>{ACTION.title}</span>
        <span className="hidden 2xl:inline" title="Funded by COST (European Cooperation in Science and Technology) under Horizon Europe">Supported by COST · Horizon Europe</span>
        <a href={ACTION.url} target="_blank" rel="noopener noreferrer" className="hover:text-ink" title="The Memorandum of Understanding is published on the official COST Action page">MoU</a>
      </footer>

      {/* Mobile bottom bar */}
      {!user.isGuest && (
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-chrome pb-[env(safe-area-inset-bottom)] lg:hidden no-print" aria-label="Quick">
          {[{ href: '/', icon: House, label: 'Home' }, { href: '/messages', icon: MessagesSquare, label: 'Messages' }, { href: '/tasks', icon: ListChecks, label: 'Tasks' }, { href: '/calendar', icon: CalendarDays, label: 'Calendar' }, { href: '/inbox', icon: Bell, label: 'Inbox' }].map((i) => (
            <Link key={i.href} href={i.href} className={cn('flex flex-col items-center gap-0.5 py-2 text-[10px]', isActive(i.href) ? 'text-primary' : 'text-muted')}>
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
        className={cn('group flex h-7 items-center gap-2 rounded-sm px-2 text-[13.5px] transition-colors duration-100',
          active ? 'bg-surface-3 text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}>
        <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-ink' : 'text-muted group-hover:text-ink-2')} />
        <span className="flex-1 truncate">{label}</span>
        {count ? <span className="rounded-full bg-primary-soft px-1.5 text-[11px] leading-4 text-primary">{count}</span> : null}
      </Link>
    </li>
  );
}

function GroupItem({ g, active }: { g: G; active: boolean }) {
  const Icon = groupIcon(g.kind);
  return (
    <li>
      <Link href={`/wg/${g.slug}`} aria-current={active ? 'page' : undefined}
        className={cn('group flex h-7 items-center gap-2 rounded-sm px-2 text-[13.5px] transition-colors duration-100', active ? 'bg-surface-3 text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}>
        {Icon ? <Icon className="h-4 w-4 shrink-0 text-muted" /> : <span className="grid w-4 shrink-0 place-items-center"><span className="h-2 w-2 rounded-full" style={{ background: g.color }} /></span>}
        <span className="min-w-0 flex-1 truncate" title={g.name}>{g.kind === 'wg' ? `${g.code} · ${g.name.split(/[&,]/)[0].trim()}` : g.name}</span>
        {g.role && g.role !== 'member' && <span className="text-[11px] text-muted">{g.role === 'leader' ? 'Lead' : g.role === 'co_leader' ? 'Co-lead' : 'Obs.'}</span>}
        {!g.mine && g.coord && <span className="text-[11px] text-muted">Coord.</span>}
      </Link>
    </li>
  );
}
