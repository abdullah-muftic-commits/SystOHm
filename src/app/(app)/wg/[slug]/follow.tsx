'use client';
import { useState, useTransition } from 'react';
import { Bell, BellRing } from 'lucide-react';
import { btn } from '@/components/ui';
import { toggleFollow } from '../../resource-actions';
export function FollowGroupButton({ id, following }: { id: string; following: boolean }) {
  const [f, setF] = useState(following);
  const [pending, start] = useTransition();
  return (
    <button disabled={pending} className={btn(f ? 'subtle' : 'secondary', 'sm')} aria-pressed={f} title="Followers get notified about new announcements, documents and decisions in this group"
      onClick={() => start(async () => { const r = await toggleFollow(id, 'group'); if (r.ok) setF((r.data as { following: boolean }).following); })}>
      {f ? <BellRing className="h-4 w-4 text-accent" /> : <Bell className="h-4 w-4" />}{f ? 'Following' : 'Follow'}
    </button>
  );
}
