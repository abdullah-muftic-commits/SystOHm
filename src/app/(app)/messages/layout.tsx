import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { listChannels } from '@/lib/messages';
import { ChannelSidebar } from '@/components/chat/channel-sidebar';
import { MessagesFrame } from './frame';

export default async function MessagesLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const channels = await asUser(u.id, (tx) => listChannels(tx, u.id));
  const groups = u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name, color: g.color }));
  return (
    <MessagesFrame sidebar={<ChannelSidebar channels={channels} groups={groups} />}>
      {children}
    </MessagesFrame>
  );
}
