'use client';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { useRealtime } from '@/components/shell/realtime';
import { useToast } from '@/components/ui-client';
import { btn } from '@/components/ui';
import { setNotificationsRead } from './actions';

export function InboxLive() {
  const router = useRouter();
  useRealtime((e) => { if (e.t === 'notification') router.refresh(); }, [router]);
  return null;
}

export function MarkAllRead({ types, disabled }: { types?: string[]; disabled?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <button disabled={disabled || pending} className={btn('secondary', 'sm')} onClick={() => start(async () => {
      const r = await setNotificationsRead('all', true, types);
      if (r.ok) { toast('success', 'All caught up'); router.refresh(); } else toast('error', r.error);
    })}>Mark all as read</button>
  );
}

export function ToggleRead({ id, read }: { id: string; read: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button aria-label={read ? 'Mark as unread' : 'Mark as read'} title={read ? 'Mark as unread' : 'Mark as read'} disabled={pending}
      onClick={(e) => { e.preventDefault(); start(async () => { await setNotificationsRead([id], !read); router.refresh(); }); }}
      className="grid h-7 w-7 place-items-center rounded-lg text-muted opacity-0 transition hover:bg-surface-3 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100">
      
    </button>
  );
}
