'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, type ComponentProps } from 'react';

type Section = 'calendar' | 'tasks';
const options = { calendar: ['month', 'list'], tasks: ['board', 'list', 'calendar', 'timeline'] };

/** Explicit deep links win. Store only choices made through the view switcher. */
export function ViewPreference({ section, explicit, userId }: { section: Section; explicit: boolean; userId: string }) {
  const router = useRouter();
  useEffect(() => {
    if (explicit) return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('view')) return;
    let choice = '';
    try { choice = localStorage.getItem(userId + ':' + section) ?? ''; } catch { /* storage is optional */ }
    if (!options[section].includes(choice)) {
      if (!matchMedia('(max-width: 639px)').matches) return;
      choice = 'list';
    }
    url.searchParams.set('view', choice);
    router.replace(url.pathname + url.search + url.hash, { scroll: false });
  }, [explicit, router, section, userId]);
  return null;
}

export function ViewLink({ section, userId, value, ...props }: ComponentProps<typeof Link> & { section: Section; userId: string; value: string }) {
  return <Link {...props} onClick={() => {
    try { localStorage.setItem(userId + ':' + section, value); } catch { /* private browsing */ }
  }} />;
}
