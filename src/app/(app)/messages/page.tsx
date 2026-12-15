import { redirect } from 'next/navigation';
import { MessagesSquare } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { listChannels } from '@/lib/messages';
import { ChannelSidebar } from '@/components/chat/channel-sidebar';

export const metadata = { title: 'Messages' };

export default async function MessagesIndex({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const u = await requireMember();
  const sp = await searchParams;
  const channels = await asUser(u.id, (tx) => listChannels(tx, u.id));
  if (sp.new === 'dm' || sp.new === 'channel') {
    const groups = u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name, color: g.color }));
    return <div className="hidden" aria-hidden><ChannelSidebar channels={[]} groups={groups} openNew={sp.new} /></div>;
  }
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="max-w-sm text-center animate-rise">
        <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-sm border border-line bg-surface-2 text-primary"><MessagesSquare className="h-7 w-7" /></div>
        <h2 className="font-display text-xl font-semibold text-ink">Pick a conversation</h2>
        <p className="mt-2 text-sm text-muted">Channels are organised by Working Group. Use threads to keep topics tidy, and turn useful discussions into tasks, decisions or knowledge pages.</p>
        {channels.length === 0 && <p className="mt-3 text-sm text-muted">You are not in any channels yet.</p>}
      </div>
    </div>
  );
}
