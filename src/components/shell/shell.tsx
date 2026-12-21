'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { FileText, Upload, Megaphone } from 'lucide-react';
import { NAV_ICONS, Mark, IconSearch, IconBell, IconPlus, IconMenu, IconClose, IconChevron, IconExternal, IconUser, IconSettings, IconSun, IconMoon, IconMonitor, IconSignOut, IconArchive, type NavIcon } from '@/components/icons/nav-icons';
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

const I = NAV_ICONS;
const NAV = [
  { key: 'home', href: '/', label: 'Home', icon: I.home },
  { key: 'catchup', href: '/catch-up', label: 'Catch up', icon: I.catchup },
  { key: 'inbox', href: '/inbox', label: 'Inbox', icon: I.inbox, count: 'notifications' as const },
  { key: 'messages', href: '/messages', label: 'Messages', icon: I.messages, module: 'messages' },
  { key: 'hub', href: '/hub', label: 'Cross-WG Hub', icon: I.hub, module: 'hub', count: 'requests' as const },
  { key: 'calendar', href: '/calendar', label: 'Calendar', icon: I.calendar, module: 'calendar' },
  { key: 'tasks', href: '/tasks', label: 'Tasks', icon: I.tasks, module: 'tasks' },
  { key: 'repository', href: '/repository', label: 'Repository', icon: I.repository, module: 'repository' },
  { key: 'decisions', href: '/decisions', label: 'Decisions', icon: I.decisions, module: 'decisions' },
  { key: 'deliverables', href: '/deliverables', label: 'Work plan', icon: I.deliverables, module: 'deliverables' },
  { key: 'maps', href: '/maps', label: 'Systems maps', icon: I.maps, module: 'maps' },
  { key: 'pages', href: '/pages', label: 'Pages', icon: I.pages, module: 'pages' },
  { key: 'databases', href: '/databases', label: 'Databases', icon: I.databases, module: 'databases' },
  { key: 'directory', href: '/people', label: 'People', icon: I.directory, module: 'directory' },
];

/** Institutional context shown in the top bar. Title and page are the official ones from the COST Action record. */
const ACTION = { code: 'CA25122', title: 'Systems Thinking for One Health implementation', short: 'SystOHm', url: 'https://www.cost.eu/actions/CA25122/' };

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
      <div className="flex h-14 shrink-0 items-center px-4">
        <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-lg">
          {branding.logoDataUrl
            ? <img src={branding.logoDataUrl} alt="" className="h-7 w-7 rounded-lg object-cover" />
            : <Mark className="h-7 w-7 shrink-0" />}
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-[15px] font-medium text-ink">{branding.platformName}</span>
            <span className="block font-mono text-[11px] text-muted">{ACTION.code}</span>
          </span>
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-4 pt-2">
        {user.isGuest ? (
          <ul className="space-y-0.5">
            <NavItem href="/guest" label="Shared with me" icon={I.guest} active={isActive('/guest')} />
            <NavItem href="/inbox" label="Inbox" icon={I.inbox} active={isActive('/inbox')} count={counts.notifications} />
          </ul>
        ) : (
          <>
            <ul className="space-y-0.5">{primary.map(navItem)}</ul>
            {(more.length > 0 || (flags.coordination && modules.coordination !== false)) && (
              <>
                <SectionLabel>Workspace</SectionLabel>
                <ul className="space-y-0.5">
                  {flags.coordination && modules.coordination !== false && <NavItem href="/coordination" label="Coordination centre" icon={I.coordination} active={isActive('/coordination')} />}
                  {more.map(navItem)}
                </ul>
              </>
            )}
            <SectionLabel>My groups</SectionLabel>
            <ul className="space-y-0.5">
              {myGroups.length === 0 && <li className="px-2.5 text-xs text-muted">You are not in a group yet.</li>}
              {myGroups.map((g) => <GroupItem key={g.id} g={g} active={pathname.startsWith(`/wg/${g.slug}`)} />)}
            </ul>
            {otherGroups.length > 0 && (
              <details className="group/d mt-1">
                <summary className="flex h-8 cursor-pointer list-none items-center gap-2 rounded-lg px-2.5 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-ink [&::-webkit-details-marker]:hidden">
                  <IconChevron className="h-3.5 w-3.5 -rotate-90 transition-transform duration-150 group-open/d:rotate-0" /> Other Working Groups
                </summary>
                <ul className="mt-0.5 space-y-0.5">{otherGroups.map((g) => <GroupItem key={g.id} g={g} active={pathname.startsWith(`/wg/${g.slug}`)} />)}</ul>
              </details>
            )}
            {(flags.outputs || flags.assistant || modules.contributions !== false) && (
              <>
                <SectionLabel>You</SectionLabel>
                <ul className="space-y-0.5">
                  {flags.assistant && <NavItem href="/assistant" label="Assistant" icon={I.assistant} active={isActive('/assistant')} />}
                  {flags.outputs && <NavItem href="/outputs" label="Public outputs" icon={I.outputs} active={isActive('/outputs')} />}
                  {modules.contributions !== false && <NavItem href="/contributions" label="My contributions" icon={I.contributions} active={isActive('/contributions')} />}
                </ul>
              </>
            )}
          </>
        )}
      </div>

      <div className="shrink-0 space-y-0.5 border-t border-line px-3 py-3">
        {flags.admin && <ul><NavItem href="/admin" label="Administration" icon={I.admin} active={isActive('/admin')} /></ul>}
        <div className="flex h-8 items-center gap-2.5 px-2.5 text-[12px] text-muted">
          <span className="grid w-[18px] place-items-center"><span className={cn('h-1.5 w-1.5 rounded-full', live ? 'bg-node' : 'bg-muted')} /></span>
          {live ? 'Live updates on' : 'Reconnecting…'}
        </div>
      </div>
    </nav>
  );

  const quick = [{ href: '/', icon: I.home, label: 'Home' }, { href: '/messages', icon: I.messages, label: 'Messages' }, { href: '/tasks', icon: I.tasks, label: 'Tasks' }, { href: '/calendar', icon: I.calendar, label: 'Calendar' }, { href: '/inbox', icon: I.inbox, label: 'Inbox' }];

  return (
    <div className="min-h-dvh bg-bg">
      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-[256px] border-r border-line bg-chrome lg:block">{sidebar}</aside>
      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-[var(--overlay)] animate-fade-in" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[84vw] max-w-[300px] border-r border-line bg-chrome animate-slide-in-right">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink" aria-label="Close navigation"><IconClose /></button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="lg:pl-[256px]">
        <header className="sticky top-0 z-20 flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-bg px-3 py-2.5 sm:px-6 no-print">
          <button onClick={() => setOpen(true)} className="grid h-9 w-9 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-surface-2 lg:hidden" aria-label="Open navigation"><IconMenu /></button>
          <button aria-keyshortcuts="Control+K" onClick={() => setPalette(true)}
            className="flex h-9 w-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-line bg-surface text-[13px] text-muted transition-colors duration-150 hover:border-line-strong hover:text-ink sm:w-56 sm:justify-start sm:px-2.5 2xl:w-72">
            <IconSearch className="h-4 w-4 shrink-0" />
            <span className="sr-only min-w-0 flex-1 text-left sm:not-sr-only">Search</span>
            <span aria-hidden className="hidden gap-1 sm:flex"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
          </button>
          {/* Institutional context: Action code, official title and funding line. */}
          <div className="hidden min-w-0 flex-1 items-center gap-2.5 xl:flex">
            <a href={ACTION.url} target="_blank" rel="noopener noreferrer" title={`COST Action ${ACTION.code}, official page`}
              className="shrink-0 rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] text-ink-2 transition-colors hover:border-line-strong hover:text-ink">{ACTION.code}</a>
            <span className="min-w-0 truncate text-[13px] text-ink-2" title={`${ACTION.title} (${ACTION.short})`}>{ACTION.title}</span>
            <span className="hidden shrink-0 text-[12px] text-muted 2xl:block" title="Funded by COST (European Cooperation in Science and Technology) under Horizon Europe">· Supported by COST · Horizon Europe</span>
          </div>
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
            <a href={ACTION.url} target="_blank" rel="noopener noreferrer" title="The Memorandum of Understanding is published on the official COST Action page"
              className="hidden h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-ink-2 transition-colors duration-150 hover:bg-surface-2 hover:text-ink md:inline-flex">
              MoU<IconExternal className="h-3.5 w-3.5 text-muted" />
            </a>
            {!user.isGuest && !archival && (
              <Menu trigger={<button className="ml-1 flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-[13px] font-medium text-primary-fg transition-colors duration-150 hover:bg-primary-hover"><IconPlus className="h-4 w-4" /><span className="sr-only sm:not-sr-only">New</span></button>}>
                <MenuLabel>Create</MenuLabel>
                <MenuItem icon={<FileText />} onSelect={() => router.push('/docs/new')}>Document</MenuItem>
                <MenuItem icon={<Upload />} onSelect={() => router.push('/repository?upload=1')}>Upload files</MenuItem>
                <MenuItem icon={<I.tasks />} onSelect={() => router.push('/tasks?new=1')}>Task</MenuItem>
                <MenuItem icon={<I.calendar />} onSelect={() => router.push('/calendar/new')}>Meeting</MenuItem>
                <MenuItem icon={<I.hub />} onSelect={() => router.push('/hub/requests/new')}>Collaboration request</MenuItem>
                <MenuItem icon={<I.decisions />} onSelect={() => router.push('/decisions/new')}>Decision record</MenuItem>
                <MenuItem icon={<I.maps />} onSelect={() => router.push('/maps/new')}>Systems map</MenuItem>
                <MenuItem icon={<I.pages />} onSelect={() => router.push('/pages?new=1')}>Page</MenuItem>
                <MenuItem icon={<I.databases />} onSelect={() => router.push('/databases?new=1')}>Database</MenuItem>
                <MenuItem icon={<Megaphone />} onSelect={() => router.push('/announcements/new')}>Announcement</MenuItem>
                <MenuItem icon={<I.messages />} onSelect={() => router.push('/messages?new=dm')}>Direct message</MenuItem>
              </Menu>
            )}
            <Link href="/inbox" className="relative grid h-9 w-9 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink">
              <IconBell /><span className="sr-only">Notifications</span>
              {counts.notifications > 0 && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 font-mono text-[10px] font-medium text-white">{counts.notifications > 99 ? '99+' : counts.notifications}<span className="sr-only"> unread</span></span>}
            </Link>
            {demoMode && user.isDemo && <DemoSwitcher currentId={user.id} />}
            <Menu trigger={<button className="ml-1 rounded-full transition-shadow hover:ring-2 hover:ring-line-strong" aria-label={`Account menu, ${user.name}`}><Avatar id={user.id} name={user.name} size={30} decorative /></button>}>
              <div className="px-2.5 pb-2 pt-1.5">
                <div className="text-sm font-medium text-ink">{user.name}</div>
                <div className="truncate text-xs text-muted">{user.email}</div>
              </div>
              <MenuSeparator />
              <MenuItem icon={<IconUser />} onSelect={() => router.push(`/people/${user.id}`)}>My profile</MenuItem>
              <MenuItem icon={<IconSettings />} onSelect={() => router.push('/settings')}>Settings & notifications</MenuItem>
              <MenuSeparator />
              <MenuLabel>Appearance</MenuLabel>
              {(['dark', 'light', 'system'] as const).map((t) => (
                <MenuItem key={t} icon={t === 'light' ? <IconSun /> : t === 'dark' ? <IconMoon /> : <IconMonitor />} onSelect={() => {
                  const d = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
                  document.documentElement.classList.toggle('dark', d);
                  start(() => setTheme(t));
                }}>{t[0].toUpperCase() + t.slice(1)}</MenuItem>
              ))}
              <MenuSeparator />
              <MenuItem icon={<IconSignOut />} onSelect={() => start(() => signOut())}>Sign out</MenuItem>
            </Menu>
          </div>
        </header>

        {archival && (
          <div className="flex items-center gap-2 border-b border-ochre/30 bg-ochre-soft px-6 py-2 text-xs text-ochre">
            <IconArchive className="h-4 w-4" /> The platform is in read-only archival mode. Content can be viewed and exported but not changed.
          </div>
        )}
        <main id="main" className="mx-auto w-full max-w-[1440px] px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pt-8">{children}</main>
      </div>

      {/* Mobile bottom bar */}
      {!user.isGuest && (
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-chrome pb-[env(safe-area-inset-bottom)] lg:hidden no-print" aria-label="Quick">
          {quick.map((i) => {
            const on = isActive(i.href);
            return (
              <Link key={i.href} href={i.href} aria-current={on ? 'page' : undefined}
                className={cn('flex flex-col items-center gap-1 py-2 text-[11px] transition-colors', on ? 'text-ink [--node-color:var(--node)]' : 'text-muted')}>
                <i.icon className="h-5 w-5" />{i.label}
              </Link>
            );
          })}
        </nav>
      )}
      <CommandPalette open={palette} onOpenChange={setPalette} isGuest={user.isGuest} groups={groups.filter((g) => g.mine || g.coord || g.kind === 'wg')} />
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="mb-1 mt-6 px-2.5 text-[12px] text-muted">{children}</div>;
}

function NavItem({ href, label, icon: Icon, active, count }: { href: string; label: string; icon: NavIcon; active: boolean; count?: number }) {
  return (
    <li>
      <Link href={href} aria-current={active ? 'page' : undefined}
        className={cn('group flex h-[34px] items-center gap-2.5 rounded-lg px-2.5 text-[14px] font-[480] transition-colors duration-150',
          active ? 'bg-surface-2 text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] [--node-color:var(--node)]' : 'text-ink-2 hover:bg-surface-2/70 hover:text-ink')}>
        <Icon className={cn('h-[18px] w-[18px] shrink-0 transition-colors', active ? 'text-ink' : 'text-muted group-hover:text-ink-2')} />
        <span className="flex-1 truncate">{label}</span>
        {count ? <span className="font-mono text-[11px] text-accent">{count}</span> : null}
      </Link>
    </li>
  );
}

function GroupItem({ g, active }: { g: G; active: boolean }) {
  return (
    <li>
      <Link href={`/wg/${g.slug}`} aria-current={active ? 'page' : undefined}
        className={cn('group flex h-[34px] items-center gap-2.5 rounded-lg px-2.5 text-[14px] font-[480] transition-colors duration-150', active ? 'bg-surface-2 text-ink' : 'text-ink-2 hover:bg-surface-2/70 hover:text-ink')}>
        <span className="grid w-[18px] shrink-0 place-items-center"><span className="h-2 w-2 rounded-full" style={{ background: g.color }} /></span>
        <span className="w-9 shrink-0 font-mono text-[11px] text-muted">{g.kind === 'wg' ? g.code : g.code.slice(0, 4)}</span>
        <span className="min-w-0 flex-1 truncate" title={g.name}>{g.kind === 'wg' ? g.name.split(/[&,]/)[0].trim() : g.name}</span>
        {g.role && g.role !== 'member' && <span className="text-[11px] text-muted">{g.role === 'leader' ? 'Lead' : g.role === 'co_leader' ? 'Co-lead' : 'Obs.'}</span>}
        {!g.mine && g.coord && <span className="text-[11px] text-muted">Coord.</span>}
      </Link>
    </li>
  );
}
