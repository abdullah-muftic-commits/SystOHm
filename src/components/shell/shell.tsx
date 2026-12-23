'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { MessagesSquare, Waypoints, CalendarDays, ListChecks, Gavel, Network, Settings, Bell, Search, Menu as MenuIcon, X, Moon, Sun, LogOut, UserRound, FileText, Upload, Megaphone, ChevronDown, Monitor, Archive, LayoutTemplate, Database } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Avatar, Kbd } from '@/components/ui';
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui-client';
import { signOut, setTheme } from '@/app/(auth)/actions';
import { CommandPalette } from './command-palette';
import { useRealtime, useRealtimeStatus } from './realtime';
import { DemoSwitcher } from './demo-switcher';
import { Mark, PatternRibbon, Swatch } from '@/components/pattern';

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
  { key: 'home', href: '/', label: 'Home' },
  { key: 'catchup', href: '/catch-up', label: 'Catch up' },
  { key: 'inbox', href: '/inbox', label: 'Inbox', count: 'notifications' as const },
  { key: 'messages', href: '/messages', label: 'Messages', module: 'messages' },
  { key: 'hub', href: '/hub', label: 'Cross-WG Hub', module: 'hub', count: 'requests' as const },
  { key: 'calendar', href: '/calendar', label: 'Calendar', module: 'calendar' },
  { key: 'tasks', href: '/tasks', label: 'Tasks', module: 'tasks' },
  { key: 'repository', href: '/repository', label: 'Repository', module: 'repository' },
  { key: 'decisions', href: '/decisions', label: 'Decisions', module: 'decisions' },
  { key: 'deliverables', href: '/deliverables', label: 'Work plan', module: 'deliverables' },
  { key: 'maps', href: '/maps', label: 'Systems maps', module: 'maps' },
  { key: 'pages', href: '/pages', label: 'Pages', module: 'pages' },
  { key: 'databases', href: '/databases', label: 'Databases', module: 'databases' },
  { key: 'directory', href: '/people', label: 'People', module: 'directory' },
];

/** Institutional context shown in the footer. Title and page are the official ones from the COST Action record. */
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
  // Everyday sections sit in the bar; the rest is one click away under More. The drawer lists everything.
  const everyday = new Set(['home', 'inbox', 'messages', 'tasks', 'calendar', 'repository', 'deliverables']);
  const primary = navigationItems.filter((n) => everyday.has(n.key));
  const more = navigationItems.filter((n) => !everyday.has(n.key)).map((n) => ({ key: n.key, href: n.href, label: n.label, count: n.count ? counts[n.count] : 0 }));
  const extra = [
    ...(flags.coordination && modules.coordination !== false ? [{ key: 'coordination', href: '/coordination', label: 'Coordination centre', count: 0 }] : []),
    ...more,
    ...(flags.assistant ? [{ key: 'assistant', href: '/assistant', label: 'Assistant', count: 0 }] : []),
    ...(flags.outputs ? [{ key: 'outputs', href: '/outputs', label: 'Public outputs', count: 0 }] : []),
    ...(modules.contributions !== false ? [{ key: 'contributions', href: '/contributions', label: 'My contributions', count: 0 }] : []),
  ];
  const bar = user.isGuest
    ? [{ key: 'guest', href: '/guest', label: 'Shared with me', count: 0 }, { key: 'inbox', href: '/inbox', label: 'Inbox', count: counts.notifications }]
    : primary.map((n) => ({ key: n.key, href: n.href, label: n.label, count: n.count ? counts[n.count] : 0 }));
  const inGroup = pathname.startsWith('/wg/');
  const inMore = !inGroup && extra.some((n) => isActive(n.href));
  const barItem = (on: boolean) => cn('relative flex h-16 items-center gap-1.5 whitespace-nowrap px-2.5 text-[15px] transition-colors min-[1400px]:px-3', on ? 'font-semibold text-ink after:absolute after:inset-x-2.5 after:bottom-0 after:h-1 after:bg-ink min-[1400px]:after:inset-x-3' : 'font-medium text-muted hover:text-ink');
  const patterned = groups.filter((g) => g.kind === 'wg');

  const drawer = (
    <nav aria-label="Main" className="flex h-full flex-col overflow-y-auto px-3 pb-6 pt-16">
      <ul>{bar.map((n) => <DrawerItem key={n.key} href={n.href} label={n.label} count={n.count} active={isActive(n.href)} />)}</ul>
      {!user.isGuest && <>
        <DrawerLabel>My groups</DrawerLabel>
        <ul>
          {myGroups.length === 0 && <li className="px-3 text-sm text-muted">You are not in a group yet.</li>}
          {myGroups.map((g) => <DrawerItem key={g.id} href={`/wg/${g.slug}`} label={groupLabel(g)} active={pathname.startsWith(`/wg/${g.slug}`)} group={g} />)}
        </ul>
        {otherGroups.length > 0 && <><DrawerLabel>Other Working Groups</DrawerLabel><ul>{otherGroups.map((g) => <DrawerItem key={g.id} href={`/wg/${g.slug}`} label={groupLabel(g)} active={pathname.startsWith(`/wg/${g.slug}`)} group={g} />)}</ul></>}
        <DrawerLabel>More</DrawerLabel>
        <ul>{extra.map((n) => <DrawerItem key={n.key} href={n.href} label={n.label} count={n.count} active={isActive(n.href)} />)}{flags.admin && <DrawerItem href="/admin" label="Administration" active={isActive('/admin')} />}</ul>
      </>}
    </nav>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      {open && (
        <div className="fixed inset-0 z-50 xl:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-[var(--overlay)] animate-fade-in" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[84vw] max-w-[340px] bg-surface animate-fade-in">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-3 z-10 grid h-10 w-10 place-items-center text-ink hover:bg-surface-2" aria-label="Close navigation"><X className="h-5 w-5" /></button>
            {drawer}
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-line bg-surface no-print">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-2 px-4 sm:px-6 lg:px-10">
          <button onClick={() => setOpen(true)} className="-ml-2 grid h-10 w-10 shrink-0 place-items-center text-ink hover:bg-surface-2 xl:hidden" aria-label="Open navigation"><MenuIcon className="h-5 w-5" /></button>
          <Link href="/" className="mr-2 flex min-w-0 items-center gap-2.5 min-[1400px]:mr-5">
            {branding.logoDataUrl ? <img src={branding.logoDataUrl} alt="" className="h-8 w-8 object-cover" /> : <Mark className="h-8 w-8 shrink-0" />}
            <span className="hidden truncate text-lg font-bold tracking-[-0.015em] text-ink sm:block">{branding.platformName}</span>
          </Link>
          <nav aria-label="Sections" className="hidden items-center xl:flex">
            {bar.map((n) => (
              <Link key={n.key} href={n.href} aria-current={isActive(n.href) ? 'page' : undefined} className={cn(barItem(isActive(n.href)), n.key === 'deliverables' && 'hidden min-[1400px]:flex')}>
                {n.label}{n.count ? <Count n={n.count} label="unread" /> : null}
              </Link>
            ))}
            {!user.isGuest && (
              <Menu align="start" trigger={<button className={barItem(inGroup)}>Groups<ChevronDown className="h-4 w-4" aria-hidden /></button>}>
                <MenuLabel>My groups</MenuLabel>
                {myGroups.length === 0 && <p className="px-2.5 py-1.5 text-sm text-muted">You are not in a group yet.</p>}
                {myGroups.map((g) => <GroupMenuItem key={g.id} g={g} onSelect={() => router.push(`/wg/${g.slug}`)} />)}
                {otherGroups.length > 0 && <><MenuSeparator /><MenuLabel>Other Working Groups</MenuLabel>{otherGroups.map((g) => <GroupMenuItem key={g.id} g={g} onSelect={() => router.push(`/wg/${g.slug}`)} />)}</>}
              </Menu>
            )}
            {!user.isGuest && (
              <Menu align="start" trigger={<button className={barItem(inMore)}>More{counts.requests > 0 && modules.hub !== false ? <Count n={counts.requests} label="requests waiting" /> : null}<ChevronDown className="h-4 w-4" aria-hidden /></button>}>
                <div className="min-[1400px]:hidden">{bar.filter((n) => n.key === 'deliverables').map((n) => <MenuItem key={n.key} onSelect={() => router.push(n.href)}>{n.label}</MenuItem>)}</div>
                {extra.map((n) => <MenuItem key={n.key} onSelect={() => router.push(n.href)}><span className="flex-1">{n.label}</span>{n.count ? <Count n={n.count} label="waiting" /> : null}</MenuItem>)}
                {flags.admin && <><MenuSeparator /><MenuItem onSelect={() => router.push('/admin')}>Administration</MenuItem></>}
              </Menu>
            )}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <button aria-keyshortcuts="Control+K" title="Search or jump to (Ctrl K)" aria-label="Search or jump to" onClick={() => setPalette(true)} className="grid h-10 w-10 place-items-center text-ink hover:bg-surface-2"><Search className="h-5 w-5" aria-hidden /></button>
            <Link href="/inbox" className={cn('relative grid h-10 w-10 place-items-center text-ink hover:bg-surface-2 xl:hidden', !user.isGuest && 'max-sm:hidden')}>
              <Bell className="h-5 w-5" aria-hidden /><span className="sr-only">Notifications</span>
              {counts.notifications > 0 && <span className="absolute right-0.5 top-0.5"><Count n={counts.notifications} label="unread" /></span>}
            </Link>
            {demoMode && user.isDemo && <DemoSwitcher currentId={user.id} />}
            {!user.isGuest && !archival && (
              <Menu trigger={<button className="h-10 bg-primary px-4 text-[15px] font-semibold text-primary-fg transition-colors hover:bg-primary-hover">New</button>}>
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
            <Menu trigger={<button className="ml-1 rounded-full transition hover:ring-2 hover:ring-line-strong" aria-label={`Account menu, ${user.name}`}><Avatar id={user.id} name={user.name} size={36} decorative /></button>}>
              <div className="px-2.5 pb-2 pt-1.5">
                <div className="font-semibold text-ink">{user.name}</div>
                <div className="truncate text-xs text-muted">{user.email}</div>
              </div>
              <MenuSeparator />
              <MenuItem icon={<UserRound />} onSelect={() => router.push(`/people/${user.id}`)}>My profile</MenuItem>
              <MenuItem icon={<Settings />} onSelect={() => router.push('/settings')}>Settings and notifications</MenuItem>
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
        </div>
      </header>

      {archival && (
        <div className="flex items-center gap-2 bg-ochre-soft px-4 py-2 text-sm text-ochre sm:px-6 lg:px-10">
          <Archive className="h-4 w-4 shrink-0" /> The platform is in read-only archival mode. Content can be viewed and exported but not changed.
        </div>
      )}
      {/* overflow-x-clip lets full-width bands (.bleed) reach the window edge without creating a sideways scroll. */}
      <div className="flex-1 overflow-x-clip"><main id="main" className="mx-auto w-full max-w-[1440px] px-4 pb-16 pt-6 sm:px-6 lg:px-10 lg:pt-8">{children}</main></div>

      <footer className="no-print mt-auto border-t border-line pb-16 lg:pb-0">
        <PatternRibbon groups={patterned} className="h-4" />
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-1.5 px-4 py-4 text-[13.5px] text-muted sm:px-6 lg:px-10">
          <a href={ACTION.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink hover:underline">COST Action {ACTION.code}</a>
          <span>{ACTION.title} ({ACTION.short})</span>
          <span title="COST: European Cooperation in Science and Technology">Supported by COST, funded by Horizon Europe</span>
          <a href={ACTION.url} target="_blank" rel="noopener noreferrer" className="hover:text-ink hover:underline" title="Published on the official COST Action page">Memorandum of Understanding</a>
          <Link href="/help" className="hover:text-ink hover:underline">Help</Link>
          <span className="flex items-center gap-1.5 lg:ml-auto"><span className={cn('h-2 w-2 rounded-full', live ? 'bg-success' : 'bg-muted')} />{live ? 'Live updates on' : 'Reconnecting…'}</span>
        </div>
      </footer>

      {/* Phone bar */}
      {!user.isGuest && (
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line-strong bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden no-print" aria-label="Quick">
          {[{ href: '/', label: 'Home' }, { href: '/messages', label: 'Messages' }, { href: '/tasks', label: 'Tasks' }, { href: '/calendar', label: 'Calendar' }, { href: '/inbox', label: 'Inbox' }].map((i) => (
            <Link key={i.href} href={i.href} aria-current={isActive(i.href) ? 'page' : undefined} className={cn('relative flex h-12 items-center justify-center gap-1 text-[13px]', isActive(i.href) ? 'font-semibold text-ink before:absolute before:inset-x-2 before:top-0 before:h-1 before:bg-ink' : 'font-medium text-muted')}>
              {i.label}{i.href === '/inbox' && counts.notifications > 0 ? <Count n={counts.notifications} label="unread" /> : null}
            </Link>
          ))}
        </nav>
      )}
      <CommandPalette open={palette} onOpenChange={setPalette} isGuest={user.isGuest} groups={groups.filter((g) => g.mine || g.coord || g.kind === 'wg')} />
    </div>
  );
}

const groupLabel = (g: G) => (g.kind === 'wg' ? g.name.split(/[&,]/)[0].trim() : g.name);
const roleLabel = (g: G) => (g.role === 'leader' ? 'Lead' : g.role === 'co_leader' ? 'Co-lead' : g.role === 'observer' ? 'Observer' : !g.mine && g.coord ? 'Coordinator' : '');

function Count({ n, label }: { n: number; label: string }) {
  return <span className="inline-grid h-[18px] min-w-[18px] place-items-center bg-accent px-1 text-[11.5px] font-bold leading-none tabular-nums text-white">{n > 99 ? '99+' : n}<span className="sr-only"> {label}</span></span>;
}

function GroupMenuItem({ g, onSelect }: { g: G; onSelect: () => void }) {
  return (
    <MenuItem onSelect={onSelect}>
      <span className="-my-0.5"><Swatch code={g.code} color={g.color} size={36} /></span>
      <span className="min-w-0 flex-1"><span className="block font-semibold leading-5 text-ink">{g.code}</span><span className="block max-w-[17rem] truncate text-[13px] leading-4 text-muted">{groupLabel(g)}</span></span>
      {roleLabel(g) && <span className="pl-3 text-[13px] text-muted">{roleLabel(g)}</span>}
    </MenuItem>
  );
}

const DrawerLabel = ({ children }: { children: React.ReactNode }) => <div className="mt-5 px-3 pb-1 text-[13px] text-muted">{children}</div>;

function DrawerItem({ href, label, active, count, group }: { href: string; label: string; active: boolean; count?: number; group?: G }) {
  return (
    <li>
      <Link href={href} aria-current={active ? 'page' : undefined} className={cn('flex min-h-11 items-center gap-3 px-3 text-base', active ? 'bg-surface-2 font-semibold text-ink' : 'text-ink-2 hover:bg-surface-2')}>
        {group && <Swatch code={group.code} color={group.color} size={28} />}
        <span className="min-w-0 flex-1 truncate">{group && group.kind === 'wg' ? `${group.code}, ${label}` : label}</span>
        {count ? <Count n={count} label="unread" /> : null}
      </Link>
    </li>
  );
}
