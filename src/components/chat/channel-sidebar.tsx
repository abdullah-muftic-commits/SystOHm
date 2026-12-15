'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Hash, Lock, Globe, Plus, Search, Users, ArrowRightLeft, BellOff, MessageSquarePlus } from 'lucide-react';
import { Avatar, Field, Input, Select, Textarea } from '@/components/ui';
import { ActionForm, Dialog, SubmitButton, Tip } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { useRealtime } from '@/components/shell/realtime';
import { createChannel, openDirect } from '@/app/(app)/messages/actions';
import { cn } from '@/lib/utils';

export type SidebarChannel = {
  id: string; title: string; channelType: string; groupId: string | null; groupCode: string | null; groupColor: string | null; visibility: string;
  unread: number; mentions: number; muted: boolean; dmPeople: { id: string; name: string }[] | null; archived: boolean;
};

export function ChannelSidebar({ channels, groups, openNew }: { channels: SidebarChannel[]; groups: { id: string; code: string; name: string; color: string }[]; openNew?: 'dm' | 'channel' | null }) {
  const path = usePathname();
  const router = useRouter();
  const [q, setQ] = useState('');
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useRealtime((e) => {
    if (e.t === 'msg' || (e.t === 'notification')) { if (!t.current) t.current = setTimeout(() => { t.current = null; router.refresh(); }, 600); }
  }, [router]);
  const f = (c: SidebarChannel) => !q || (c.title + (c.dmPeople ?? []).map((p) => p.name).join(' ')).toLowerCase().includes(q.toLowerCase());
  const hub = channels.filter((c) => !c.groupId && (c.channelType === 'hub' || c.channelType === 'topic') && f(c));
  const byGroup = new Map<string, SidebarChannel[]>();
  for (const c of channels.filter((c) => c.groupId && c.channelType !== 'request' && f(c))) byGroup.set(c.groupCode!, [...(byGroup.get(c.groupCode!) ?? []), c]);
  const requests = channels.filter((c) => c.channelType === 'request' && f(c));
  const dms = channels.filter((c) => (c.channelType === 'dm' || c.channelType === 'group_dm') && f(c));
  return (
    <nav className="flex h-full min-h-0 flex-col" aria-label="Conversations">
      <div className="flex items-center gap-2 px-3 pb-2 pt-3">
        <h1 className="font-display text-lg font-semibold text-ink">Messages</h1>
        <div className="ml-auto flex gap-1">
          <NewDirect initialOpen={openNew === 'dm'} />
          <NewChannel groups={groups} initialOpen={openNew === 'channel'} />
        </div>
      </div>
      <div className="relative px-3 pb-2">
        <Search className="pointer-events-none absolute left-5 top-1/2 h-3.5 w-3.5 -translate-y-[70%] text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a conversation" aria-label="Find a conversation"
          className="h-8 w-full rounded-lg border border-line bg-surface pl-7 pr-2 text-xs outline-none focus:border-primary" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {hub.length > 0 && <Section title="Across the Action">{hub.map((c) => <Row key={c.id} c={c} active={path === `/messages/${c.id}`} />)}</Section>}
        {[...byGroup.entries()].map(([code, list]) => (
          <Section key={code} title={<span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: list[0].groupColor ?? undefined }} />{code}</span>}>
            {list.map((c) => <Row key={c.id} c={c} active={path === `/messages/${c.id}`} />)}
          </Section>
        ))}
        {requests.length > 0 && <Section title="Collaboration requests">{requests.map((c) => <Row key={c.id} c={c} active={path === `/messages/${c.id}`} />)}</Section>}
        <Section title="Direct messages">
          {dms.length === 0 && <p className="px-2 py-1 text-xs text-muted">No conversations yet.</p>}
          {dms.map((c) => <Row key={c.id} c={c} active={path === `/messages/${c.id}`} />)}
        </Section>
      </div>
    </nav>
  );
}

function Section({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return <div className="mt-3"><div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">{title}</div><ul className="space-y-px">{children}</ul></div>;
}

function Row({ c, active }: { c: SidebarChannel; active: boolean }) {
  const isDm = c.channelType === 'dm' || c.channelType === 'group_dm';
  const Icon = c.channelType === 'request' ? ArrowRightLeft : c.visibility === 'private' || c.visibility === 'project' ? Lock : c.channelType === 'hub' || c.visibility === 'action' ? Globe : c.visibility === 'selected_groups' ? Users : Hash;
  const label = isDm ? (c.dmPeople ?? []).map((p) => p.name).join(', ') || 'Just you' : c.title;
  const bold = c.unread > 0 && !c.muted;
  return (
    <li>
      <Link href={`/messages/${c.id}`} aria-current={active ? 'page' : undefined}
        className={cn('group flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors', active ? 'bg-primary-soft text-ink' : 'text-ink-2 hover:bg-surface-2', c.archived && 'opacity-60')}>
        {isDm ? (c.dmPeople?.length === 1 ? <Avatar id={c.dmPeople[0].id} name={c.dmPeople[0].name} size={20} /> : <span className="grid h-5 w-5 place-items-center rounded-md bg-surface-3 text-[10px] font-semibold text-muted">{(c.dmPeople?.length ?? 0) + 1}</span>)
          : <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-primary' : 'text-muted')} />}
        <span className={cn('min-w-0 flex-1 truncate', bold && 'font-semibold text-ink')}>{label}</span>
        {c.muted && <BellOff className="h-3 w-3 text-muted" aria-label="Muted" />}
        {c.mentions > 0 ? <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white animate-pop" aria-label={`${c.mentions} mentions`}>@{c.mentions}</span>
          : bold ? <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-fg" aria-label={`${c.unread} unread`}>{c.unread > 99 ? '99+' : c.unread}</span> : null}
      </Link>
    </li>
  );
}

function NewDirect({ initialOpen }: { initialOpen?: boolean }) {
  const [open, setOpen] = useState(!!initialOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="New direct message" description="Private conversation with one or more people. Only the participants can read it."
      trigger={<Tip content="New direct message"><button className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="New direct message"><MessageSquarePlus className="h-4 w-4" /></button></Tip>}
>
      <ActionForm action={openDirect} className="space-y-3">
        <Field label="To"><PeoplePicker name="people" placeholder="Search for people…" /></Field>
        <div className="flex justify-end"><SubmitButton>Open conversation</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

function NewChannel({ groups, initialOpen }: { groups: { id: string; code: string; name: string; color: string }[]; initialOpen?: boolean }) {
  const [group, setGroup] = useState(groups[0]?.id ?? '');
  const [open, setOpen] = useState(!!initialOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="New channel" description="Topic channels keep discussions focused and searchable. Prefer them to long email chains."
      trigger={<Tip content="New channel"><button className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="New channel"><Plus className="h-4 w-4" /></button></Tip>}>
      <ActionForm action={createChannel} className="space-y-3">
        <Field label="Name" hint="Lower case, short, e.g. “survey-design”."><Input name="title" required placeholder="survey-design" autoFocus /></Field>
        <Field label="Purpose (optional)"><Textarea name="topic" placeholder="What is this channel for?" className="min-h-14" /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Belongs to"><Select name="group_id" value={group} onChange={(e) => setGroup(e.target.value)}>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}<option value="">The whole Action (Action-wide)</option>
          </Select></Field>
          <Field label="Who can read it"><Select name="visibility" defaultValue={group ? 'group' : 'action'} key={group}>
            {group ? <><option value="group">Members of the group</option><option value="action">Everyone in the Action</option><option value="private">Only people I invite</option></>
              : <><option value="action">Everyone in the Action</option><option value="private">Only people I invite</option></>}
          </Select></Field>
        </div>
        <div className="flex justify-end"><SubmitButton>Create channel</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}
