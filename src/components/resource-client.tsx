'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Bookmark, BookmarkCheck, Bell, BellRing, Share2, Ellipsis, Pin, Archive, Trash, Link as LinkIcon, X, Search, Pencil, RotateCcw, Users, Lock, Globe, Eye, MessageSquareText, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Avatar, Badge, Button, Field, Input, Select, Textarea, btn } from './ui';
import { ActionForm, ActionButton, Dialog, Menu, MenuItem, MenuSeparator, SubmitButton, useToast, CopyButton, type ActionResult } from './ui-client';
import { toggleBookmark, toggleFollow, setPinned, moveToTrash, restoreFromTrash, setArchived, updateSharing, addLink, removeLink, addComment, resolveComment, deleteComment, updateDetails } from '@/app/(app)/resource-actions';
import { VISIBILITY_OPTIONS } from '@/lib/permissions';
import { useRealtime } from './shell/realtime';

export type PersonLite = { id: string; name: string };
export type GroupLite = { id: string; code: string; name: string; color: string };

/* ----------------------------------------------------------------------------- People picker */
export function PeoplePicker({ name, initial = [], guests = false, single = false, placeholder = 'Add people…', onChange }: {
  name: string; initial?: PersonLite[]; guests?: boolean; single?: boolean; placeholder?: string; onChange?: (p: PersonLite[]) => void;
}) {
  const [sel, setSel] = useState<PersonLite[]>(initial);
  const [q, setQ] = useState('');
  const [res, setRes] = useState<(PersonLite & { institution?: string | null; isGuest?: boolean })[]>([]);
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    const t = setTimeout(async () => {
      if (!focus) return;
      const r = await fetch(`/api/people?q=${encodeURIComponent(q)}${guests ? '&guests=1' : ''}`);
      if (r.ok) setRes((await r.json()).people);
    }, 150);
    return () => clearTimeout(t);
  }, [q, focus, guests]);
  const update = (n: PersonLite[]) => { setSel(n); onChange?.(n); };
  return (
    <div className="relative">
      {sel.map((p) => <input key={p.id} type="hidden" name={name} value={p.id} />)}
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1 focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/15">
        {sel.map((p) => (
          <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-surface-2 py-0.5 pl-0.5 pr-2 text-xs animate-pop">
            <Avatar id={p.id} name={p.name} size={18} />{p.name}
            <button type="button" aria-label={`Remove ${p.name}`} onClick={() => update(sel.filter((x) => x.id !== p.id))} className="text-muted hover:text-danger"><X className="h-3 w-3" /></button>
          </span>
        ))}
        {(!single || sel.length === 0) && (
          <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)}
            placeholder={sel.length ? '' : placeholder} className="min-w-[120px] flex-1 bg-transparent py-1 text-sm outline-none" aria-label={placeholder} />
        )}
      </div>
      {focus && res.filter((r) => !sel.some((s) => s.id === r.id)).length > 0 && (
        <ul className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-lift animate-pop">
          {res.filter((r) => !sel.some((s) => s.id === r.id)).map((p) => (
            <li key={p.id}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { update(single ? [p] : [...sel, p]); setQ(''); }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2">
                <Avatar id={p.id} name={p.name} size={22} /><span className="flex-1">{p.name}</span>
                {p.isGuest && <Badge tone="ochre">Guest</Badge>}
                <span className="truncate text-xs text-muted">{p.institution}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------------- Toolbar */
export function ResourceToolbar({ id, href, title, level, canShare, bookmarked, following, pinned, archived, deleted, kind, sharing, children }: {
  id: string; href: string; title: string; level: number; canShare: boolean; bookmarked: boolean; following: boolean; pinned?: boolean; archived?: boolean; deleted?: boolean;
  kind: string; sharing?: SharingProps; children?: React.ReactNode;
}) {
  const [bm, setBm] = useState(bookmarked);
  const [fo, setFo] = useState(following);
  const [, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const [shareOpen, setShareOpen] = useState(false);
  if (deleted) return (
    <div className="flex items-center gap-2">
      <Badge tone="danger">In trash</Badge>
      {level >= 4 && <ActionButton action={() => restoreFromTrash(id)} variant="primary" size="sm"><RotateCcw className="h-4 w-4" />Restore</ActionButton>}
    </div>
  );
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {children}
      <button className={btn('ghost', 'icon-sm')} title={bm ? 'Remove from saved items' : 'Save for later'} aria-pressed={bm}
        onClick={() => start(async () => { const r = await toggleBookmark(id); if (r.ok) { setBm((r.data as { bookmarked: boolean }).bookmarked); toast('success', (r.data as { bookmarked: boolean }).bookmarked ? 'Saved to your homepage' : 'Removed from saved items'); } })}>
        {bm ? <BookmarkCheck className="h-4 w-4 text-accent" /> : <Bookmark className="h-4 w-4" />}
      </button>
      <button className={btn('ghost', 'icon-sm')} title={fo ? 'Stop following' : 'Follow — get notified about changes'} aria-pressed={fo}
        onClick={() => start(async () => { const r = await toggleFollow(id); if (r.ok) setFo((r.data as { following: boolean }).following); })}>
        {fo ? <BellRing className="h-4 w-4 text-accent" /> : <Bell className="h-4 w-4" />}
      </button>
      {canShare && sharing && (
        <Dialog open={shareOpen} onOpenChange={setShareOpen} wide title={`Share “${title}”`} description="Choose who can see and work on this item. Shared groups see the same item — no copies are made."
          trigger={<button className={btn('secondary', 'sm')}><Share2 className="h-4 w-4" />Share</button>}>
          <SharingForm id={id} level={level} {...sharing} onDone={() => setShareOpen(false)} />
        </Dialog>
      )}
      <Menu trigger={<button className={btn('ghost', 'icon-sm')} aria-label="More actions"><Ellipsis className="h-4 w-4" /></button>}>
        <div className="px-1 py-1"><CopyButton text={`/r/${id}`} label="Copy stable link" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface-2" /></div>
        {level >= 4 && <MenuItem icon={<Pin />} onSelect={() => start(async () => { await setPinned(id, !pinned); router.refresh(); })}>{pinned ? 'Unpin from workspace' : 'Pin to workspace'}</MenuItem>}
        {level >= 4 && <MenuItem icon={<Archive />} onSelect={() => start(async () => { const r = await setArchived(id, !archived); toast(r.ok ? 'success' : 'error', r.ok ? (r.message ?? '') : r.error); router.refresh(); })}>{archived ? 'Unarchive' : 'Archive'}</MenuItem>}
        <MenuItem icon={<Eye />} onSelect={() => router.push(`/audit?resource=${id}`)}>History & audit trail</MenuItem>
        {level >= 4 && <><MenuSeparator /><MenuItem danger icon={<Trash />} onSelect={() => {
          if (!confirm(`Move “${title}” to the trash? Managers can restore it for 30 days.`)) return;
          start(async () => { const r = await moveToTrash(id); toast(r.ok ? 'success' : 'error', r.ok ? (r.message ?? '') : r.error); if (r.ok) router.push(kind === 'channel' ? '/messages' : '/repository?view=trash'); });
        }}>Move to trash</MenuItem></>}
      </Menu>
    </div>
  );
}

/* ----------------------------------------------------------------------------- Sharing */
export type SharingProps = {
  visibility: string; memberLevel: string; actionLevel: string; ownerGroup: GroupLite | null; allGroups: GroupLite[];
  sharedGroups: { groupId: string; level: string }[]; grants: { userId: string; name: string; level: string; isGuest: boolean; expiresAt: string | null; canShare: boolean }[];
  hasProject?: boolean;
};

function SharingForm({ id, level, visibility, memberLevel, actionLevel, ownerGroup, allGroups, sharedGroups, grants, hasProject, onDone }: SharingProps & { id: string; level: number; onDone: () => void }) {
  const [vis, setVis] = useState(visibility);
  const [groups, setGroups] = useState(new Set(sharedGroups.map((g) => g.groupId)));
  const [people, setPeople] = useState(grants);
  const manager = level >= 4;
  return (
    <ActionForm action={updateSharing.bind(null, id)} success="Access updated" onSuccess={onDone} className="space-y-5">
      {manager ? (
        <>
          <Field label="Who can access">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {VISIBILITY_OPTIONS.filter((o) => (o.value !== 'project' || hasProject) && (ownerGroup || ['private', 'action'].includes(o.value))).map((o) => (
                <label key={o.value} className={cn('flex cursor-pointer gap-2.5 rounded-xl border p-3 transition', vis === o.value ? 'border-primary bg-primary-soft/60' : 'border-line hover:border-line-strong')}>
                  <input type="radio" name="visibility" value={o.value} checked={vis === o.value} onChange={() => setVis(o.value)} className="mt-1 accent-[var(--primary)]" />
                  <span><span className="block text-sm font-medium text-ink">{o.label}{o.value === 'group' && ownerGroup ? ` (${ownerGroup.code})` : ''}</span><span className="text-xs text-muted">{o.help}</span></span>
                </label>
              ))}
            </div>
          </Field>
          {['group', 'selected_groups', 'action', 'external', 'project'].includes(vis) && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Members of the audience can"><Select name="member_level" defaultValue={memberLevel}><option value="view">View</option><option value="comment">Comment</option><option value="edit">Edit</option></Select></Field>
              {vis === 'action' && <Field label="Everyone else in the Action can"><Select name="action_level" defaultValue={actionLevel}><option value="view">View</option><option value="comment">Comment</option><option value="edit">Edit</option></Select></Field>}
            </div>
          )}
          {['selected_groups', 'action'].includes(vis) && (
            <Field label="Also show in these groups' workspaces" hint="The same item appears in each selected group — there is one copy with one history.">
              <div className="space-y-1.5">
                {allGroups.filter((g) => g.id !== ownerGroup?.id).map((g) => (
                  <div key={g.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
                    <input type="checkbox" name="groups" value={g.id} checked={groups.has(g.id)} onChange={(e) => setGroups((s) => { const n = new Set(s); e.target.checked ? n.add(g.id) : n.delete(g.id); return n; })} className="accent-[var(--primary)]" aria-label={g.name} />
                    <span className="h-2 w-2 rounded-full" style={{ background: g.color }} /><span className="flex-1 text-sm"><b>{g.code}</b> · {g.name}</span>
                    {groups.has(g.id) && <Select name={`group_level_${g.id}`} defaultValue={sharedGroups.find((s) => s.groupId === g.id)?.level ?? 'view'} className="h-8 w-28 text-xs"><option value="view">View</option><option value="comment">Comment</option><option value="edit">Edit</option></Select>}
                  </div>
                ))}
              </div>
            </Field>
          )}
        </>
      ) : <p className="text-sm text-muted">You can add individual people. Only managers can change the overall audience.</p>}

      <Field label="Specific people" hint={vis === 'external' || vis === 'private' ? 'Guests can be added here; they see only what is explicitly shared with them.' : 'Guests can only be added when access is “Private” or “Group + external guests”.'}>
        <PeoplePicker name="__picker" guests={vis === 'external' || vis === 'private'} initial={[]} placeholder="Search for a person…"
          onChange={(p) => { if (p.length) setPeople((s) => [...s, ...p.filter((x) => !s.some((y) => y.userId === x.id)).map((x) => ({ userId: x.id, name: x.name, level: 'view', isGuest: false, expiresAt: null, canShare: false }))]); }} />
        <ul className="mt-2 space-y-1.5">
          {people.map((p) => (
            <li key={p.userId} className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-3 py-2">
              <input type="hidden" name="grant_user" value={p.userId} />
              <Avatar id={p.userId} name={p.name} size={24} /><span className="flex-1 text-sm">{p.name}{p.isGuest && <Badge tone="ochre" className="ml-2">Guest</Badge>}</span>
              <Select name={`grant_level_${p.userId}`} defaultValue={p.level} className="h-8 w-28 text-xs" aria-label="Access level">
                <option value="view">View</option><option value="comment">Comment</option><option value="edit">Edit</option>{manager && <option value="manage">Manage</option>}
              </Select>
              <Input type="date" name={`grant_expires_${p.userId}`} defaultValue={p.expiresAt?.slice(0, 10) ?? ''} className="h-8 w-36 text-xs" title="Access expires on (optional)" aria-label="Expires on" />
              <label className="flex items-center gap-1 text-xs text-muted"><input type="checkbox" name={`grant_share_${p.userId}`} defaultChecked={p.canShare} />can share</label>
              <button type="button" onClick={() => setPeople((s) => s.filter((x) => x.userId !== p.userId))} className="text-muted hover:text-danger" aria-label={`Remove ${p.name}`}><X className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      </Field>
      <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
        <span className="flex items-center gap-1.5 text-xs text-muted"><Lock className="h-3.5 w-3.5" />Enforced by the database for every request, search and download.</span>
        <SubmitButton>Save access</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function VisibilityBadge({ visibility, groups }: { visibility: string; groups?: string[] }) {
  const o = VISIBILITY_OPTIONS.find((v) => v.value === visibility);
  const Icon = visibility === 'private' ? Lock : visibility === 'action' ? Globe : Users;
  return <Badge tone={visibility === 'private' ? 'neutral' : visibility === 'action' ? 'primary' : 'info'} title={o?.help}><Icon className="h-3 w-3" />{o?.label ?? visibility}{groups?.length ? ` + ${groups.join(', ')}` : ''}</Badge>;
}

/* ----------------------------------------------------------------------------- Details editing */
export function DetailsDialog({ id, values, categories, metaFields }: {
  id: string; values: { title: string; description: string | null; category: string | null; tags: string[]; doi: string | null; citation: string | null; licence: string | null; dataClassification: string; metadata: Record<string, unknown> };
  categories: string[]; metaFields: { key: string; label: string; type: string; options?: string[] }[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} wide title="Edit details" trigger={<button className={btn('ghost', 'xs')}><Pencil className="h-3.5 w-3.5" />Edit details</button>}>
      <ActionForm action={updateDetails.bind(null, id)} success="Details saved" onSuccess={() => setOpen(false)} className="space-y-3">
        <Field label="Title"><Input name="title" defaultValue={values.title} required /></Field>
        <Field label="Description"><Textarea name="description" defaultValue={values.description ?? ''} /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Category"><Select name="category" defaultValue={values.category ?? ''}><option value="">—</option>{categories.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Tags" hint="Comma-separated"><Input name="tags" defaultValue={values.tags.join(', ')} /></Field>
          <Field label="DOI (optional)"><Input name="doi" defaultValue={values.doi ?? ''} placeholder="10.xxxx/…" /></Field>
          <Field label="Licence (optional)"><Select name="licence" defaultValue={values.licence ?? ''}><option value="">—</option>{['CC BY 4.0', 'CC BY-SA 4.0', 'CC BY-NC 4.0', 'CC0 1.0', 'All rights reserved', 'Other'].map((l) => <option key={l}>{l}</option>)}</Select></Field>
          <Field label="Data classification"><Select name="data_classification" defaultValue={values.dataClassification}><option value="public">Public</option><option value="internal">Internal</option><option value="confidential">Confidential</option><option value="restricted">Restricted (personal data)</option></Select></Field>
          {metaFields.map((f) => (
            <Field key={f.key} label={f.label}>
              {f.type === 'select' ? <Select name={`meta_${f.key}`} defaultValue={String(values.metadata[f.key] ?? '')}><option value="">—</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</Select>
                : <Input name={`meta_${f.key}`} type={f.type === 'date' ? 'date' : f.type === 'url' ? 'url' : 'text'} defaultValue={String(values.metadata[f.key] ?? '')} />}
            </Field>
          ))}
        </div>
        <Field label="Citation (optional)"><Textarea name="citation" defaultValue={values.citation ?? ''} className="min-h-16" /></Field>
        <div className="flex justify-end"><SubmitButton>Save details</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

/* ----------------------------------------------------------------------------- Links */
export function LinksPanel({ id, canEdit, links }: { id: string; canEdit: boolean; links: { linkId: string; id: string; kind: string; title: string; relation: string; direction: 'out' | 'in'; href: string }[] }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ id: string; title: string; kind: string }[]>([]);
  const router = useRouter();
  const toast = useToast();
  const [, start] = useTransition();
  useEffect(() => {
    if (!q.trim()) { setRes([]); return; }
    const t = setTimeout(async () => { const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=6`); if (r.ok) setRes((await r.json()).results.filter((x: { kind: string; id: string }) => x.kind !== 'person' && x.kind !== 'message' && x.id !== id)); }, 200);
    return () => clearTimeout(t);
  }, [q, id]);
  return (
    <div>
      {links.length === 0 && <p className="text-sm text-muted">No related items yet.</p>}
      <ul className="space-y-1">
        {links.map((l) => (
          <li key={l.linkId + l.direction} className="group flex items-center gap-2 text-sm">
            <span className="w-24 shrink-0 text-xs text-muted">{l.direction === 'in' ? `← ${l.relation}` : l.relation}</span>
            <Link href={l.href} className="min-w-0 flex-1 truncate text-primary hover:underline">{l.title}</Link>
            {canEdit && l.direction === 'out' && <button className="opacity-0 group-hover:opacity-100 text-muted hover:text-danger" aria-label="Remove link" onClick={() => start(async () => { await removeLink(l.linkId); router.refresh(); })}><X className="h-3.5 w-3.5" /></button>}
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="relative mt-3">
          <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2"><Search className="h-3.5 w-3.5 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Link a related item…" className="h-8 flex-1 bg-transparent text-sm outline-none" aria-label="Find item to link" /></div>
          {res.length > 0 && (
            <ul className="absolute z-20 mt-1 w-full rounded-xl border border-line bg-surface p-1 shadow-lift">
              {res.map((r) => (
                <li key={r.id}><button className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2" onClick={() => start(async () => {
                  const fd = new FormData(); fd.set('to', r.id); fd.set('relation', 'related');
                  const x = await addLink(id, fd); if (!x.ok) toast('error', x.error); setQ(''); router.refresh();
                })}><LinkIcon className="h-3.5 w-3.5 text-muted" /><span className="flex-1 truncate">{r.title}</span><span className="text-xs text-muted">{r.kind}</span></button></li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------------- Comments */
export type CommentRow = { id: string; parentId: string | null; body: string; createdBy: string; authorName: string; createdAt: string; resolvedAt: string | null; anchorText: string | null; anchorId: string | null; kind: string; deletedAt: string | null };

export function renderMentions(body: string) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of body.matchAll(/@\[([^\]]{1,120})\]\(([0-9a-f-]{36})\)/g)) {
    parts.push(body.slice(last, m.index));
    parts.push(<Link key={m.index} href={`/people/${m[2]}`} className="rounded bg-primary-soft px-1 font-medium text-primary">@{m[1]}</Link>);
    last = (m.index ?? 0) + m[0].length;
  }
  parts.push(body.slice(last));
  return parts;
}

export function CommentsPanel({ resourceId, comments, canComment, userId, canResolveAll, anchorFilter, onAnchorClick, emptyText = 'No comments yet.' }: {
  resourceId: string; comments: CommentRow[]; canComment: boolean; userId: string; canResolveAll: boolean; anchorFilter?: string | null;
  onAnchorClick?: (anchorId: string) => void; emptyText?: string;
}) {
  const router = useRouter();
  const [showResolved, setShowResolved] = useState(false);
  const [, start] = useTransition();
  useRealtime((e) => { if (e.t === 'comment' && e.r === resourceId) router.refresh(); }, [resourceId]);
  const roots = comments.filter((c) => !c.parentId && (showResolved || !c.resolvedAt) && (!anchorFilter || c.anchorId === anchorFilter));
  const resolvedCount = comments.filter((c) => !c.parentId && c.resolvedAt).length;
  return (
    <div className="space-y-3">
      {canComment && !anchorFilter && (
        <ActionForm action={addComment.bind(null, resourceId)} resetOnSuccess className="space-y-2">
          <Textarea name="body" placeholder="Add a comment… Use @Name to mention someone." className="min-h-16 text-sm" required />
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" name="kind" value="review" />Mark as formal review</label>
            <SubmitButton size="sm">Comment</SubmitButton>
          </div>
        </ActionForm>
      )}
      {roots.length === 0 && <p className="text-sm text-muted">{emptyText}</p>}
      {roots.map((c) => {
        const replies = comments.filter((r) => r.parentId === c.id);
        return (
          <div key={c.id} className={cn('rounded-xl border p-3 animate-fade-in', c.resolvedAt ? 'border-line bg-surface-2/50 opacity-75' : 'border-line bg-surface')}>
            {c.anchorText && <button onClick={() => c.anchorId && onAnchorClick?.(c.anchorId)} className="mb-2 block w-full truncate border-l-2 border-ochre pl-2 text-left text-xs italic text-muted hover:text-ink">“{c.anchorText}”</button>}
            <CommentBody c={c} />
            {replies.map((r) => <div key={r.id} className="mt-3 border-l-2 border-line pl-3"><CommentBody c={r} /></div>)}
            <div className="mt-2 flex items-center gap-2">
              {canComment && !c.resolvedAt && <ReplyBox resourceId={resourceId} parentId={c.id} />}
              {(canResolveAll || c.createdBy === userId) && (
                <button className="ml-auto flex items-center gap-1 text-xs text-muted hover:text-success" onClick={() => start(async () => { await resolveComment(c.id, !c.resolvedAt); router.refresh(); })}>
                  <Check className="h-3.5 w-3.5" />{c.resolvedAt ? 'Reopen' : 'Resolve'}
                </button>
              )}
              {c.createdBy === userId && !c.deletedAt && <button className="text-xs text-muted hover:text-danger" onClick={() => { if (confirm('Delete this comment?')) start(async () => { await deleteComment(c.id); router.refresh(); }); }}>Delete</button>}
            </div>
          </div>
        );
      })}
      {resolvedCount > 0 && <button onClick={() => setShowResolved((s) => !s)} className="text-xs text-muted underline">{showResolved ? 'Hide' : 'Show'} {resolvedCount} resolved</button>}
    </div>
  );
}

function CommentBody({ c }: { c: CommentRow }) {
  return (
    <div className="flex gap-2.5">
      <Avatar id={c.createdBy} name={c.authorName} size={26} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-xs"><b className="text-ink">{c.authorName}</b><span className="text-muted">{new Date(c.createdAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>{c.kind === 'review' && <Badge tone="primary">Review</Badge>}</div>
        <p className={cn('mt-0.5 whitespace-pre-wrap break-words text-sm', c.deletedAt ? 'italic text-muted' : 'text-ink-2')}>{renderMentions(c.body)}</p>
      </div>
    </div>
  );
}

function ReplyBox({ resourceId, parentId }: { resourceId: string; parentId: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button onClick={() => setOpen(true)} className="flex items-center gap-1 text-xs text-muted hover:text-primary"><MessageSquareText className="h-3.5 w-3.5" />Reply</button>;
  return (
    <ActionForm action={addComment.bind(null, resourceId)} resetOnSuccess onSuccess={() => setOpen(false)} className="flex w-full gap-2">
      <input type="hidden" name="parent_id" value={parentId} />
      <Input name="body" placeholder="Reply…" autoFocus required className="h-8 text-sm" />
      <SubmitButton size="sm">Reply</SubmitButton>
    </ActionForm>
  );
}

export { Button };
export type { ActionResult };
