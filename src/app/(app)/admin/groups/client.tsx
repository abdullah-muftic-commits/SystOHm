'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Pencil, GripVertical, Archive, ArchiveRestore, Check, Settings2 } from 'lucide-react';
import { ActionForm, ActionButton, Dialog, SubmitButton, useToast } from '@/components/ui-client';
import { Field, Input, Select, Textarea, btn } from '@/components/ui';
import { saveGroup, setGroupArchived, reorderGroups } from '../actions';
import { cn } from '@/lib/utils';

const SWATCHES = ['#D9482B', '#E5A220', '#23795A', '#148294', '#1F4E8C', '#5B4BA6', '#C93F7E', '#8A6A4F'];
export type AdminGroup = { id: string; slug: string; code: string; name: string; kind: string; color: string; description: string | null; objectives: string | null; archivedAt: string | null; members: number; leaders: string[] };

function GroupForm({ g, onDone }: { g?: AdminGroup; onDone: () => void }) {
  const [color, setColor] = useState(g?.color ?? SWATCHES[3]);
  const [code, setCode] = useState(g?.code ?? '');
  const [name, setName] = useState(g?.name ?? '');
  return (
    <ActionForm action={saveGroup.bind(null, g?.id ?? null)} onSuccess={onDone} className="space-y-4">
      <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/50 p-3">
        <span className="rounded-md px-2 py-1 text-xs font-medium text-white transition-colors" style={{ background: color }}>{code || 'CODE'}</span>
        <span className="truncate text-sm font-medium text-ink">{name || 'Group name'}</span><span className="ml-auto text-xs text-muted">Preview</span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[8rem_1fr_10rem]">
        <Field label="Code" required><Input name="code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={12} required placeholder="WG6" /></Field>
        <Field label="Name" required><Input name="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} /></Field>
        <Field label="Kind"><Select name="kind" defaultValue={g?.kind ?? 'wg'}><option value="wg">Working Group</option><option value="committee">Committee</option><option value="network">Network / community</option></Select></Field>
      </div>
      <Field label="Description"><Textarea name="description" defaultValue={g?.description ?? ''} className="min-h-16" /></Field>
      <Field label="Objectives"><Textarea name="objectives" defaultValue={g?.objectives ?? ''} className="min-h-24" /></Field>
      <div><div className="mb-2 text-sm font-medium text-ink">Colour</div>
        <div className="flex flex-wrap items-center gap-2">{SWATCHES.map((c) => (
          <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Colour ${c}`} aria-pressed={color === c} className={cn('grid h-8 w-8 place-items-center rounded-full transition', color === c && 'ring-2 ring-offset-2 ring-offset-surface')} style={{ background: c, ['--tw-ring-color' as string]: c }}>{color === c && <Check className="h-4 w-4 text-white" />}</button>
        ))}<input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Custom colour" className="h-8 w-10 cursor-pointer rounded border border-line" /></div>
        <input type="hidden" name="color" value={color} /></div>
      <div className="flex justify-end"><SubmitButton>{g ? 'Save group' : 'Create group'}</SubmitButton></div>
    </ActionForm>
  );
}

export function NewGroupButton() {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen} wide title="New group" description="Members, channels and pages are added afterwards from the group's own workspace."
    trigger={<button className={btn('primary')}><Plus className="h-4 w-4" />New group</button>}><GroupForm onDone={() => setOpen(false)} /></Dialog>;
}

export function GroupList({ groups }: { groups: AdminGroup[] }) {
  const [order, setOrder] = useState(groups.filter((g) => !g.archivedAt));
  const [drag, setDrag] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminGroup | null>(null);
  const [, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const archived = groups.filter((g) => g.archivedAt);
  const move = (from: number, to: number) => setOrder((o) => { const n = [...o]; const [x] = n.splice(from, 1); n.splice(to, 0, x); return n; });
  const commit = (list: AdminGroup[]) => start(async () => { const r = await reorderGroups(list.map((g) => g.id)); if (!r.ok) toast('error', r.error); else { toast('success', 'Order saved'); router.refresh(); } });
  const Row = ({ g, i }: { g: AdminGroup; i?: number }) => (
    <li draggable={i !== undefined} onDragStart={() => setDrag(g.id)} onDragEnd={() => { setDrag(null); commit(order); }}
      onDragOver={(e) => { e.preventDefault(); if (i === undefined || !drag || drag === g.id) return; const from = order.findIndex((x) => x.id === drag); if (from !== i) move(from, i); }}
      className={cn('group flex items-center gap-3 bg-surface px-4 py-3 transition', drag === g.id && 'scale-[0.99] opacity-50', g.archivedAt && 'opacity-60')}>
      {i !== undefined && (
        <span className="flex flex-col">
          <button type="button" className="cursor-grab text-muted hover:text-ink active:cursor-grabbing" aria-label={`Move ${g.code}. Use arrow keys to reorder.`}
            onKeyDown={(e) => { if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); const n = [...order]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setOrder(n); commit(n); } if (e.key === 'ArrowDown' && i < order.length - 1) { e.preventDefault(); const n = [...order]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setOrder(n); commit(n); } }}>
            <GripVertical className="h-4 w-4" /></button>
        </span>
      )}
      <span className="w-14 shrink-0 rounded-md px-2 py-1 text-center text-xs font-medium text-white" style={{ background: `color-mix(in oklab, ${g.color} 70%, black)` }}>{g.code}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-ink">{g.name}</div>
        <div className="truncate text-xs text-muted">{({ wg: 'Working Group', committee: 'Committee', network: 'Network' } as Record<string, string>)[g.kind]} · {g.members} member{g.members === 1 ? '' : 's'}{g.leaders.length ? ` · led by ${g.leaders.join(', ')}` : ' · no leader appointed'}</div>
      </div>
      <Link href={`/wg/${g.slug}/customise`} className={btn('ghost', 'xs')} title="Members and workspace"><Settings2 className="h-3.5 w-3.5" />Members</Link>
      <button type="button" className={btn('ghost', 'xs')} onClick={() => setEditing(g)} aria-label={`Edit ${g.code}`}><Pencil className="h-3.5 w-3.5" /></button>
      {g.archivedAt
        ? <ActionButton action={setGroupArchived.bind(null, g.id, false)} variant="ghost" size="xs" title="Restore"><ArchiveRestore className="h-3.5 w-3.5" /></ActionButton>
        : <ActionButton action={setGroupArchived.bind(null, g.id, true)} variant="ghost" size="xs" title="Archive" confirm={`Archive ${g.code}? It disappears from navigation; all content is kept and it can be restored.`}><Archive className="h-3.5 w-3.5" /></ActionButton>}
    </li>
  );
  return (
    <>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line shadow-soft">{order.map((g, i) => <Row key={g.id} g={g} i={i} />)}</ul>
      <p className="mt-2 text-xs text-muted">Drag to reorder (or focus the handle and use the arrow keys). The order is used in navigation, dashboards and reports.</p>
      {archived.length > 0 && <><h2 className="mb-2 mt-8 text-sm font-medium text-muted">Archived</h2><ul className="divide-y divide-line overflow-hidden rounded-2xl border border-dashed border-line">{archived.map((g) => <Row key={g.id} g={g} />)}</ul></>}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} wide title={editing ? `Edit ${editing.code}` : ''}>
        {editing && <GroupForm g={editing} onDone={() => setEditing(null)} />}
      </Dialog>
    </>
  );
}
