'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft, Undo2, Redo2, Eye, Send, Trash2, Copy, GripVertical, Plus, Settings2, Heading as HeadingIcon, Type, MessageSquareQuote, Minus, Table2, Image as ImageIcon,
  Link2, Megaphone, CalendarDays, ListChecks, Files, Database, FileStack, Search, X, Bold, Italic, List, ListOrdered, Upload, Check, CircleAlert, Loader2, Keyboard, RotateCcw, PanelRightClose, PanelRightOpen,
} from 'lucide-react';
import { useToast } from '@/components/ui-client';
import { btn, Input, Select, Field } from '@/components/ui';
import { saveDraft, publishPage, discardDraft } from '@/app/(app)/pages/actions';
import { BLOCK_TYPES, COVERS, PAGE_ICONS, WIDTHS, makeBlock, newId, type Block, type BlockProps, type BlockType, type PageDraft } from '@/lib/page-model';
import { renderMarkdown } from '@/lib/markdown-core';
import { cn } from '@/lib/utils';

const ICONS: Record<BlockType, React.ComponentType<{ className?: string }>> = {
  heading: HeadingIcon, text: Type, callout: MessageSquareQuote, divider: Minus, table: Table2, image: ImageIcon, links: Link2,
  announcements: Megaphone, calendar: CalendarDays, tasks: ListChecks, documents: Files, database: Database, subpages: FileStack,
};
const SPAN: Record<number, string> = { 1: 'col-span-1', 2: 'col-span-2', 3: 'col-span-3', 4: 'col-span-4', 5: 'col-span-5', 6: 'col-span-6', 7: 'col-span-7', 8: 'col-span-8', 9: 'col-span-9', 10: 'col-span-10', 11: 'col-span-11', 12: 'col-span-12' };
const TONE_BG: Record<string, string> = { info: 'border-info/30 bg-info/8', success: 'border-success/30 bg-success/8', warning: 'border-ochre/40 bg-ochre-soft/60', accent: 'border-accent/30 bg-accent-soft/60' };
const WIDTH = { narrow: 'max-w-3xl', normal: 'max-w-5xl', wide: 'max-w-[90rem]' };

type Ctx = { groupId: string | null; groupCode: string | null; visibility: string };
type Opt = { id: string; title: string; groupId: string | null };
type Status = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

export function PageEditor({ pageId, version: v0, initial, hasDraft, draftNote, context, groups, databases, projects, folders }: {
  pageId: string; version: number; initial: PageDraft; hasDraft: boolean; draftNote: string | null; context: Ctx;
  groups: { id: string; code: string; name: string; color: string }[]; databases: { id: string; title: string; views: { id: string; name: string; type: string }[] }[];
  projects: Opt[]; folders: Opt[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [draft, setDraft] = useState<PageDraft>(initial);
  const [sel, setSel] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>('saved');
  const [err, setErr] = useState<string | null>(null);
  const [palette, setPalette] = useState<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState<'page' | 'block'>('page');
  const [busy, setBusy] = useState<null | 'publish' | 'discard'>(null);
  const [drag, setDrag] = useState<{ id: string; over: string | null; after: boolean } | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const draftRef = useRef(draft); draftRef.current = draft;
  const versionRef = useRef(v0);
  const changeNo = useRef(0);
  const savedNo = useRef(0);
  const saving = useRef(false);
  const hist = useRef<{ past: PageDraft[]; future: PageDraft[]; key: string | null; at: number }>({ past: [], future: [], key: null, at: 0 });
  const gridRef = useRef<HTMLDivElement>(null);

  /** Every change goes through here: it feeds undo/redo (typing in one field is grouped) and schedules an autosave. */
  const commit = useCallback((fn: (d: PageDraft) => PageDraft, key: string | null = null) => {
    const cur = draftRef.current;
    const next = fn(cur);
    if (next === cur) return;
    const h = hist.current;
    const now = Date.now();
    if (!(key && h.key === key && now - h.at < 1200)) { h.past.push(cur); if (h.past.length > 150) h.past.shift(); }
    h.future = []; h.key = key; h.at = now;
    draftRef.current = next;
    setDraft(next);
    changeNo.current += 1;
    setStatus((s) => (s === 'conflict' ? s : 'dirty'));
  }, []);
  const undo = useCallback(() => {
    const h = hist.current; const prev = h.past.pop(); if (!prev) return;
    h.future.push(draftRef.current); h.key = null; draftRef.current = prev; setDraft(prev); changeNo.current += 1; setStatus((s) => (s === 'conflict' ? s : 'dirty'));
  }, []);
  const redo = useCallback(() => {
    const h = hist.current; const next = h.future.pop(); if (!next) return;
    h.past.push(draftRef.current); h.key = null; draftRef.current = next; setDraft(next); changeNo.current += 1; setStatus((s) => (s === 'conflict' ? s : 'dirty'));
  }, []);

  const save = useCallback(async (): Promise<boolean> => {
    if (saving.current) return false;
    if (savedNo.current === changeNo.current) return true;
    saving.current = true; setStatus('saving');
    const no = changeNo.current;
    const r = await saveDraft(pageId, draftRef.current, versionRef.current);
    saving.current = false;
    if (r.ok && r.data) {
      versionRef.current = r.data.version; savedNo.current = no; setErr(null);
      setStatus(changeNo.current === no ? 'saved' : 'dirty');
      return changeNo.current === no;
    }
    const msg = r.ok ? 'Could not save.' : r.error;
    setErr(msg); setStatus(/someone else/i.test(msg) ? 'conflict' : 'error');
    return false;
  }, [pageId]);

  useEffect(() => {
    if (status !== 'dirty') return;
    const t = setTimeout(() => { void save(); }, 1200);
    return () => clearTimeout(t);
  }, [status, draft, save]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (savedNo.current !== changeNo.current) { e.preventDefault(); } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const flush = async () => { for (let i = 0; i < 4 && savedNo.current !== changeNo.current; i++) { if (!(await save()) && (status === 'conflict' || status === 'error')) break; } return savedNo.current === changeNo.current; };
  const preview = async () => { if (await flush()) router.push(`/pages/${pageId}?draft=1`); };
  const publish = async () => {
    setBusy('publish');
    if (!(await flush())) { setBusy(null); toast('error', 'Save the draft before publishing.'); return; }
    const r = await publishPage(pageId, draftRef.current, versionRef.current);
    setBusy(null);
    if (!r.ok) { toast('error', r.error); if (/someone else/i.test(r.error)) setStatus('conflict'); return; }
    toast('success', 'Page published'); changeNo.current = savedNo.current; router.push(`/pages/${pageId}`); router.refresh();
  };
  const discard = async () => {
    if (!confirm('Discard all unpublished changes to this page? The published version stays as it is.')) return;
    setBusy('discard');
    const r = await discardDraft(pageId);
    setBusy(null);
    if (!r.ok) { toast('error', r.error); return; }
    changeNo.current = savedNo.current; router.push(`/pages/${pageId}`); router.refresh();
  };

  /* ---------------------------------------------------------------- block operations */
  const upd = (id: string, fn: (b: Block) => Block, key: string | null = null) => commit((d) => ({ ...d, blocks: d.blocks.map((b) => (b.id === id ? fn(b) : b)) }), key);
  const setP = <K extends BlockType>(id: string, patch: Partial<BlockProps[K]>, key: string | null = null) => upd(id, (b) => ({ ...b, props: { ...b.props, ...patch } as Block['props'] }), key);
  const insert = (type: BlockType, at: number) => {
    const b = makeBlock(type, context.groupId);
    commit((d) => { const blocks = [...d.blocks]; blocks.splice(at, 0, b); return { ...d, blocks }; });
    setSel(b.id); setTab('block'); setPalette(null); setJustAdded(b.id);
    setTimeout(() => document.querySelector<HTMLElement>(`[data-block="${b.id}"] [data-autofocus]`)?.focus(), 60);
  };
  const remove = (id: string) => {
    const i = draftRef.current.blocks.findIndex((b) => b.id === id);
    commit((d) => ({ ...d, blocks: d.blocks.filter((b) => b.id !== id) }));
    const next = draftRef.current.blocks[i + 1] ?? draftRef.current.blocks[i - 1];
    setSel(next && next.id !== id ? next.id : null);
    toast('info', 'Block removed — press Ctrl+Z to undo');
  };
  const duplicate = (id: string) => {
    const i = draftRef.current.blocks.findIndex((b) => b.id === id); if (i < 0) return;
    const copy = { ...structuredClone(draftRef.current.blocks[i]), id: newId() };
    commit((d) => { const blocks = [...d.blocks]; blocks.splice(i + 1, 0, copy); return { ...d, blocks }; });
    setSel(copy.id); setJustAdded(copy.id);
  };
  const moveTo = (id: string, targetId: string, after: boolean) => commit((d) => {
    if (id === targetId) return d;
    const blocks = [...d.blocks]; const from = blocks.findIndex((b) => b.id === id); if (from < 0) return d;
    const [m] = blocks.splice(from, 1);
    let to = blocks.findIndex((b) => b.id === targetId); if (to < 0) return d;
    if (after) to += 1;
    blocks.splice(to, 0, m); return { ...d, blocks };
  });
  const shift = (id: string, dir: -1 | 1) => commit((d) => {
    const blocks = [...d.blocks]; const i = blocks.findIndex((b) => b.id === id); const j = i + dir;
    if (i < 0 || j < 0 || j >= blocks.length) return d;
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]]; return { ...d, blocks };
  });

  /* ---------------------------------------------------------------- keyboard */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const el = e.target as HTMLElement;
      const typing = el.closest('input, textarea, select, [contenteditable=true]') !== null;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
      if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); return; }
      if (typing) { if (e.key === 'Escape') (el as HTMLElement).blur(); return; }
      if (e.key === '/' && !mod) { e.preventDefault(); const i = sel ? draftRef.current.blocks.findIndex((b) => b.id === sel) + 1 : draftRef.current.blocks.length; setPalette(i); return; }
      if (!sel) return;
      if (e.key === 'Escape') { setSel(null); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(sel); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(sel); return; }
      if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); shift(sel, -1); return; }
      if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); shift(sel, 1); return; }
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); upd(sel, (b) => ({ ...b, w: Math.max(1, Math.min(12, b.w + (e.key === 'ArrowRight' ? 1 : -1))) }), `w:${sel}`); return; }
      if (!e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const bl = draftRef.current.blocks; const i = bl.findIndex((b) => b.id === sel); const n = bl[i + (e.key === 'ArrowDown' ? 1 : -1)];
        if (n) { e.preventDefault(); setSel(n.id); document.querySelector<HTMLElement>(`[data-block="${n.id}"]`)?.focus(); }
      }
    };
    // Capture phase, so the editor's shortcuts take precedence over the application-wide ones.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  /* ---------------------------------------------------------------- resizing */
  const startResize = (id: string, axis: 'x' | 'y', e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const grid = gridRef.current; if (!grid) return;
    const b = draftRef.current.blocks.find((x) => x.id === id); if (!b) return;
    const el = (e.currentTarget as HTMLElement).closest('[data-block]') as HTMLElement;
    const col = (grid.getBoundingClientRect().width + 20) / 12;
    const x0 = e.clientX, y0 = e.clientY, w0 = b.w, h0 = el.querySelector<HTMLElement>('[data-body]')?.offsetHeight ?? 120;
    document.body.style.cursor = axis === 'x' ? 'ew-resize' : 'ns-resize';
    const move = (ev: PointerEvent) => {
      if (axis === 'x') { const w = Math.max(2, Math.min(12, Math.round(w0 + (ev.clientX - x0) / col))); upd(id, (bb) => (bb.w === w ? bb : { ...bb, w }), `w:${id}`); }
      else { const h = Math.max(40, Math.min(1600, Math.round((h0 + ev.clientY - y0) / 10) * 10)); upd(id, (bb) => (bb.h === h ? bb : { ...bb, h }), `h:${id}`); }
    };
    const up = () => { document.body.style.cursor = ''; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const selected = draft.blocks.find((b) => b.id === sel) ?? null;
  const canUndo = hist.current.past.length > 0, canRedo = hist.current.future.length > 0;
  const cover = draft.cover ? COVERS[draft.cover] : null;

  return (
    <div className="-mt-2">
      {/* Toolbar */}
      <div className="sticky top-14 z-30 -mx-2 mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface/90 px-3 py-2 shadow-soft backdrop-blur lg:top-16">
        <Link href={`/pages/${pageId}`} className={btn('ghost', 'sm')} onClick={async (e) => { if (savedNo.current !== changeNo.current) { e.preventDefault(); await flush(); router.push(`/pages/${pageId}`); } }}>
          <ArrowLeft className="h-4 w-4" />Done</Link>
        <span className="mx-1 h-5 w-px bg-line" />
        <button type="button" className={btn('ghost', 'icon-sm')} onClick={undo} disabled={!canUndo} aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)"><Undo2 className="h-4 w-4" /></button>
        <button type="button" className={btn('ghost', 'icon-sm')} onClick={redo} disabled={!canRedo} aria-label="Redo (Ctrl+Shift+Z)" title="Redo (Ctrl+Shift+Z)"><Redo2 className="h-4 w-4" /></button>
        <SaveState status={status} />
        <span className="flex-1" />
        <button type="button" className={btn('ghost', 'icon-sm')} onClick={() => setHelpOpen((o) => !o)} aria-label="Keyboard shortcuts" aria-expanded={helpOpen}><Keyboard className="h-4 w-4" /></button>
        {(hasDraft || status !== 'saved' || hist.current.past.length > 0) && <button type="button" className={btn('ghost', 'sm')} onClick={discard} disabled={!!busy}><RotateCcw className="h-3.5 w-3.5" />Discard draft</button>}
        <button type="button" className={btn('secondary', 'sm')} onClick={preview} disabled={!!busy || status === 'conflict'}><Eye className="h-3.5 w-3.5" />Preview</button>
        <button type="button" className={btn('primary', 'sm')} onClick={publish} disabled={!!busy || status === 'conflict'}>{busy === 'publish' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}Publish</button>
        <button type="button" className={cn(btn('ghost', 'icon-sm'), 'hidden lg:inline-flex')} onClick={() => setPanelOpen((o) => !o)} aria-label={panelOpen ? 'Hide settings panel' : 'Show settings panel'}>{panelOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}</button>
      </div>
      {helpOpen && (
        <div className="mb-4 grid gap-x-8 gap-y-1 rounded-2xl border border-line bg-surface-2/60 p-4 text-xs text-ink-2 animate-fade-in sm:grid-cols-2 lg:grid-cols-3">
          {[['/', 'Insert a block'], ['↑ ↓', 'Select previous / next block'], ['Alt + ↑ ↓', 'Move the selected block'], ['Alt + ← →', 'Make it narrower / wider'], ['Ctrl + D', 'Duplicate'], ['Delete', 'Remove the selected block'], ['Ctrl + Z / Ctrl + Shift + Z', 'Undo / redo'], ['Ctrl + S', 'Save the draft now'], ['Esc', 'Leave a field / deselect']].map(([k, l]) => (
            <div key={k} className="flex justify-between gap-3"><kbd className="rounded border border-line bg-surface px-1.5 font-mono">{k}</kbd><span>{l}</span></div>))}
        </div>
      )}
      {draftNote && <p className="mb-3 rounded-xl bg-ochre-soft/70 px-3 py-2 text-sm text-ink">{draftNote} Your edits continue from theirs.</p>}
      {err && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/8 px-3 py-2.5 text-sm text-danger">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /><span className="flex-1">{err}</span>
          {status === 'conflict' ? <button type="button" className={btn('secondary', 'xs')} onClick={() => { changeNo.current = savedNo.current; location.reload(); }}>Reload</button>
            : <button type="button" className={btn('secondary', 'xs')} onClick={() => void save()}>Try again</button>}
        </div>
      )}

      <div className="flex items-start gap-6">
        {/* Canvas */}
        <div className={cn('mx-auto w-full min-w-0', WIDTH[draft.width])} onClick={(e) => { if (e.target === e.currentTarget) setSel(null); }}>
          <div className={cn('relative overflow-hidden rounded-3xl transition-all duration-300', cover ? 'h-32 sm:h-40' : 'h-3')} style={cover ? { background: cover.css } : undefined} />
          <div className={cn('relative', cover ? '-mt-9 px-2 sm:px-6' : 'mt-2')}>
            <button type="button" onClick={() => { setTab('page'); setPanelOpen(true); }} title="Change icon"
              className={cn('mb-2 grid h-16 w-16 place-items-center rounded-2xl border border-line bg-surface text-3xl shadow-lift transition', !draft.icon && 'border-dashed text-base text-muted')}>{draft.icon ?? 'Icon'}</button>
            <input value={draft.title} onChange={(e) => commit((d) => ({ ...d, title: e.target.value }), 'title')} aria-label="Page title" placeholder="Untitled page" maxLength={300}
              className="w-full bg-transparent font-display text-4xl font-semibold tracking-tight text-ink outline-none placeholder:text-muted/60" />
            <p className="mt-1 text-xs text-muted">{context.groupCode ? `Page in ${context.groupCode}` : context.visibility === 'private' ? 'Private page' : 'Action-wide page'} · Drag the handle to move a block, the right edge to resize it. Press <kbd className="rounded border border-line px-1 font-mono">/</kbd> to add a block.</p>
          </div>

          <div ref={gridRef} className="mt-6 grid grid-cols-12 gap-5" onClick={(e) => { if (e.target === e.currentTarget) setSel(null); }}>
            {draft.blocks.map((b, i) => {
              const Icon = ICONS[b.type];
              const isSel = sel === b.id;
              const dropHere = drag && drag.over === b.id && drag.id !== b.id;
              const vertical = b.w === 12;
              return (
                <div key={b.id} data-block={b.id} tabIndex={0} role="group" aria-label={`${BLOCK_TYPES[b.type].label} block, ${b.w} of 12 columns wide`}
                  onFocus={(e) => { if (e.target === e.currentTarget || !isSel) { setSel(b.id); } }}
                  onClick={() => { setSel(b.id); setTab('block'); }}
                  onDragOver={(e) => { if (!drag) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); const after = vertical ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2; if (drag.over !== b.id || drag.after !== after) setDrag({ ...drag, over: b.id, after }); }}
                  onDrop={(e) => { e.preventDefault(); if (drag && drag.over) moveTo(drag.id, drag.over, drag.after); setDrag(null); }}
                  className={cn('group/b relative min-w-0 rounded-2xl outline-none transition-[box-shadow,opacity] duration-150', SPAN[b.w] ?? 'col-span-12',
                    isSel ? 'ring-2 ring-primary/60 ring-offset-4 ring-offset-[var(--bg,transparent)]' : 'hover:ring-1 hover:ring-line-strong hover:ring-offset-4 focus-visible:ring-2 focus-visible:ring-primary/40',
                    drag?.id === b.id && 'opacity-40', justAdded === b.id && 'animate-pop')}>
                  {dropHere && <span aria-hidden className={cn('pointer-events-none absolute z-20 rounded-full bg-accent shadow-[0_0_0_3px_rgba(200,100,59,.2)]',
                    vertical ? cn('inset-x-0 h-1', drag!.after ? '-bottom-3' : '-top-3') : cn('inset-y-0 w-1', drag!.after ? '-right-3' : '-left-3'))} />}
                  {/* Block toolbar */}
                  <div className={cn('absolute -top-3 right-2 z-10 flex items-center gap-0.5 rounded-lg border border-line bg-surface px-1 py-0.5 shadow-soft transition', isSel ? 'opacity-100' : 'pointer-events-none opacity-0 group-hover/b:pointer-events-auto group-hover/b:opacity-100')}>
                    <button type="button" draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.id); setDrag({ id: b.id, over: null, after: false }); }} onDragEnd={() => setDrag(null)}
                      className="cursor-grab px-0.5 text-muted hover:text-ink active:cursor-grabbing" aria-label="Drag to move (or Alt+arrow keys)" title="Drag to move"><GripVertical className="h-3.5 w-3.5" /></button>
                    <span className="flex items-center gap-1 px-1 text-[11px] text-muted"><Icon className="h-3 w-3" />{BLOCK_TYPES[b.type].label}</span>
                    <select aria-label="Width" value={b.w} onChange={(e) => upd(b.id, (bb) => ({ ...bb, w: Number(e.target.value) }))} onClick={(e) => e.stopPropagation()}
                      className="h-6 rounded border-0 bg-transparent px-0.5 text-[11px] text-ink-2 outline-none hover:bg-surface-2">
                      {[...new Set([...WIDTHS, b.w])].sort((a, z) => a - z).map((w) => <option key={w} value={w}>{w === 12 ? 'Full' : `${w}/12`}</option>)}
                    </select>
                    <button type="button" className="rounded p-1 text-muted hover:bg-surface-2 hover:text-ink" onClick={(e) => { e.stopPropagation(); setSel(b.id); setTab('block'); setPanelOpen(true); }} aria-label="Block settings" title="Settings"><Settings2 className="h-3.5 w-3.5" /></button>
                    <button type="button" className="rounded p-1 text-muted hover:bg-surface-2 hover:text-ink" onClick={(e) => { e.stopPropagation(); duplicate(b.id); }} aria-label="Duplicate block" title="Duplicate (Ctrl+D)"><Copy className="h-3.5 w-3.5" /></button>
                    <button type="button" className="rounded p-1 text-muted hover:bg-danger/10 hover:text-danger" onClick={(e) => { e.stopPropagation(); remove(b.id); }} aria-label="Remove block" title="Remove (Delete)"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                  <div data-body style={b.h ? { minHeight: b.h } : undefined} className="h-full">
                    <BlockEditor b={b} selected={isSel} setP={(patch, key) => setP(b.id, patch, key)} ctx={context} groups={groups} databases={databases} />
                  </div>
                  {/* Resize handles */}
                  <span onPointerDown={(e) => startResize(b.id, 'x', e)} role="separator" aria-orientation="vertical" aria-label="Resize width" title="Drag to resize"
                    className={cn('absolute -right-2.5 top-1/2 z-10 h-10 w-1.5 -translate-y-1/2 cursor-ew-resize rounded-full bg-primary/70 transition', isSel ? 'opacity-100' : 'opacity-0 group-hover/b:opacity-60')} />
                  <span onPointerDown={(e) => startResize(b.id, 'y', e)} role="separator" aria-orientation="horizontal" aria-label="Resize height" title="Drag to set a minimum height (double-click to reset)"
                    onDoubleClick={() => upd(b.id, (bb) => ({ ...bb, h: null }))}
                    className={cn('absolute -bottom-2.5 left-1/2 z-10 h-1.5 w-10 -translate-x-1/2 cursor-ns-resize rounded-full bg-primary/70 transition', isSel ? 'opacity-100' : 'opacity-0 group-hover/b:opacity-60')} />
                  {/* Insert after */}
                  <button type="button" onClick={(e) => { e.stopPropagation(); setPalette(i + 1); }} aria-label="Insert a block after this one"
                    className="absolute -bottom-3.5 left-3 z-10 grid h-6 w-6 place-items-center rounded-full border border-line bg-surface text-muted opacity-0 shadow-soft transition hover:border-primary hover:text-primary group-hover/b:opacity-100"><Plus className="h-3.5 w-3.5" /></button>
                </div>
              );
            })}
            <button type="button" onClick={() => setPalette(draft.blocks.length)}
              className="col-span-12 flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line py-6 text-sm text-muted transition hover:border-primary/50 hover:bg-primary/5 hover:text-primary">
              <Plus className="h-4 w-4" />Add a block <kbd className="rounded border border-line px-1 font-mono text-[10px]">/</kbd></button>
          </div>
        </div>

        {/* Settings panel */}
        {panelOpen && (
          <aside className="sticky top-32 hidden max-h-[calc(100vh-9rem)] w-80 shrink-0 overflow-y-auto rounded-2xl border border-line bg-surface shadow-soft animate-fade-in lg:block" aria-label="Settings">
            <div role="tablist" className="flex border-b border-line p-1">
              {(['page', 'block'] as const).map((t) => (
                <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} disabled={t === 'block' && !selected}
                  className={cn('flex-1 rounded-lg px-3 py-1.5 text-sm transition disabled:opacity-40', tab === t ? 'bg-surface-2 font-medium text-ink' : 'text-muted hover:text-ink')}>{t === 'page' ? 'Page' : selected ? BLOCK_TYPES[selected.type].label : 'Block'}</button>
              ))}
            </div>
            <div className="space-y-5 p-4">
              {tab === 'page' || !selected ? <PageSettings d={draft} commit={commit} /> : (
                <BlockSettings b={selected} upd={(fn, key) => upd(selected.id, fn, key)} setP={(patch, key) => setP(selected.id, patch, key)} groups={groups} databases={databases} projects={projects} folders={folders} ctx={context} />
              )}
            </div>
          </aside>
        )}
      </div>

      {palette !== null && <Palette onPick={(t) => insert(t, palette)} onClose={() => setPalette(null)} />}
    </div>
  );
}

function SaveState({ status }: { status: Status }) {
  const map: Record<Status, [React.ReactNode, string, string]> = {
    saved: [<Check key="i" className="h-3.5 w-3.5" />, 'Draft saved', 'text-success'],
    dirty: [<span key="i" className="h-2 w-2 rounded-full bg-ochre" />, 'Unsaved changes', 'text-ochre'],
    saving: [<Loader2 key="i" className="h-3.5 w-3.5 animate-spin" />, 'Saving…', 'text-muted'],
    error: [<CircleAlert key="i" className="h-3.5 w-3.5" />, 'Not saved', 'text-danger'],
    conflict: [<CircleAlert key="i" className="h-3.5 w-3.5" />, 'Edited elsewhere', 'text-danger'],
  };
  const [i, l, c] = map[status];
  return <span role="status" aria-live="polite" className={cn('ml-1 inline-flex items-center gap-1.5 text-xs transition-colors', c)}>{i}{l}</span>;
}

/* ================================================================ Palette */
function Palette({ onPick, onClose }: { onPick: (t: BlockType) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const items = useMemo(() => (Object.keys(BLOCK_TYPES) as BlockType[]).filter((t) => `${BLOCK_TYPES[t].label} ${BLOCK_TYPES[t].hint}`.toLowerCase().includes(q.toLowerCase())), [q]);
  const groupsOf = ['Basic', 'Live data'];
  return (
    <div className="fixed inset-0 z-50 grid place-items-start justify-center bg-[var(--overlay)] pt-[14vh] backdrop-blur-[2px] animate-fade-in" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Insert a block" className="w-[min(34rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-line bg-surface shadow-lift animate-pop">
        <div className="flex items-center gap-2 border-b border-line px-4"><Search className="h-4 w-4 text-muted" />
          <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} placeholder="Search blocks…" aria-label="Search blocks" className="h-12 flex-1 bg-transparent text-sm outline-none"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
              if (e.key === 'Enter' && items[i]) { e.preventDefault(); onPick(items[i]); }
              if (e.key === 'Escape') onClose();
            }} />
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-ink"><X className="h-4 w-4" /></button>
        </div>
        <div className="max-h-[55vh] overflow-y-auto p-2">
          {items.length === 0 && <p className="p-4 text-center text-sm text-muted">No block matches “{q}”.</p>}
          {groupsOf.map((g) => {
            const list = items.filter((t) => BLOCK_TYPES[t].group === g);
            if (!list.length) return null;
            return (
              <div key={g} className="mb-1">
                <div className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{g}</div>
                <div className="grid gap-1 sm:grid-cols-2">{list.map((t) => {
                  const Icon = ICONS[t]; const active = items[i] === t;
                  return (
                    <button key={t} type="button" onClick={() => onPick(t)} onMouseEnter={() => setI(items.indexOf(t))}
                      className={cn('flex items-center gap-3 rounded-xl px-2.5 py-2 text-left transition', active ? 'bg-primary/8 ring-1 ring-primary/25' : 'hover:bg-surface-2')}>
                      <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg border', g === 'Basic' ? 'border-line bg-surface-2 text-ink-2' : 'border-accent/30 bg-accent-soft text-accent')}><Icon className="h-4 w-4" /></span>
                      <span className="min-w-0"><span className="block text-sm font-medium text-ink">{BLOCK_TYPES[t].label}</span><span className="block truncate text-xs text-muted">{BLOCK_TYPES[t].hint}</span></span>
                    </button>
                  );
                })}</div>
              </div>
            );
          })}
        </div>
        <div className="border-t border-line bg-surface-2/50 px-4 py-2 text-[11px] text-muted">↑↓ to choose · Enter to insert · Esc to close</div>
      </div>
    </div>
  );
}

/* ================================================================ Inline block editors */
type SetP = (patch: Record<string, unknown>, key?: string | null) => void;

function AutoText({ value, onChange, className, placeholder, label, autoFocus, onKeyDown, taRef }: { value: string; onChange: (v: string) => void; className?: string; placeholder?: string; label: string; autoFocus?: boolean; onKeyDown?: React.KeyboardEventHandler<HTMLTextAreaElement>; taRef?: React.RefObject<HTMLTextAreaElement | null> }) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = taRef ?? own;
  useEffect(() => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } }, [value, ref]);
  return <textarea ref={ref} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} placeholder={placeholder} rows={1} data-autofocus={autoFocus ? '' : undefined} onKeyDown={onKeyDown}
    className={cn('block w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-muted/70', className)} />;
}

function MdEditor({ value, onChange, selected, placeholder, compact }: { value: string; onChange: (v: string) => void; selected: boolean; placeholder: string; compact?: boolean }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const wrap = (before: string, after = before, ph = 'text') => {
    const el = ta.current; if (!el) return;
    const s = el.selectionStart, e = el.selectionEnd, mid = value.slice(s, e) || ph;
    onChange(value.slice(0, s) + before + mid + after + value.slice(e));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + before.length, s + before.length + mid.length); });
  };
  const line = (prefix: string) => {
    const el = ta.current; if (!el) return;
    const s = el.selectionStart; const ls = value.lastIndexOf('\n', s - 1) + 1;
    onChange(value.slice(0, ls) + prefix + value.slice(ls));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + prefix.length, s + prefix.length); });
  };
  if (!selected) {
    return value.trim()
      ? <div className={cn('prose-sc max-w-none cursor-text', compact && 'text-[15px] [&>p:first-child]:mt-0 [&>p:last-child]:mb-0')} dangerouslySetInnerHTML={{ __html: renderMarkdown(value) }} />
      : <p className="cursor-text py-1 text-muted/70">{placeholder}</p>;
  }
  return (
    <div className="space-y-1.5">
      <div className="flex gap-0.5 text-muted" role="toolbar" aria-label="Formatting">
        {[[Bold, 'Bold', () => wrap('**')], [Italic, 'Italic', () => wrap('_')], [Link2, 'Link', () => wrap('[', '](https://)', 'link text')], [List, 'Bulleted list', () => line('- ')], [ListOrdered, 'Numbered list', () => line('1. ')]].map(([I, l, f]) => {
          const Ico = I as React.ComponentType<{ className?: string }>;
          return <button key={l as string} type="button" onMouseDown={(e) => e.preventDefault()} onClick={f as () => void} aria-label={l as string} title={l as string} className="rounded p-1 hover:bg-surface-2 hover:text-ink"><Ico className="h-3.5 w-3.5" /></button>;
        })}
        <span className="ml-auto self-center text-[10px]">Markdown</span>
      </div>
      <AutoText taRef={ta} value={value} onChange={onChange} label="Text" placeholder={placeholder} autoFocus className="min-h-16 font-[inherit] leading-relaxed text-ink"
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'b') { e.preventDefault(); wrap('**'); } if ((e.ctrlKey || e.metaKey) && e.key === 'i') { e.preventDefault(); wrap('_'); } }} />
    </div>
  );
}

function BlockEditor({ b, selected, setP, ctx, groups, databases }: { b: Block; selected: boolean; setP: SetP; ctx: Ctx; groups: { id: string; code: string }[]; databases: { id: string; title: string; views: { id: string; name: string }[] }[] }) {
  const p = b.props as Record<string, unknown>;
  switch (b.type) {
    case 'heading': {
      const lv = p.level as number;
      return <AutoText value={p.text as string} onChange={(v) => setP({ text: v }, `t:${b.id}`)} label="Heading" placeholder="Heading" autoFocus
        className={cn('font-display font-semibold text-ink', lv === 1 ? 'text-3xl' : lv === 2 ? 'text-2xl' : 'text-lg')} />;
    }
    case 'text': return <MdEditor value={p.md as string} onChange={(v) => setP({ md: v }, `t:${b.id}`)} selected={selected} placeholder="Write something… (Markdown: **bold**, _italic_, - lists, [links](https://…))" />;
    case 'callout': return (
      <div className={cn('flex gap-3 rounded-2xl border px-4 py-3.5', TONE_BG[p.tone as string])}>
        {(p.icon as string) && <span className="text-xl leading-none">{p.icon as string}</span>}
        <div className="min-w-0 flex-1"><MdEditor value={p.md as string} onChange={(v) => setP({ md: v }, `t:${b.id}`)} selected={selected} placeholder="Callout text" compact /></div>
      </div>
    );
    case 'divider': return <div className="py-2"><hr className="border-line" /></div>;
    case 'table': return <TableEditor rows={p.rows as string[][]} header={p.header as boolean} onChange={(rows, key) => setP({ rows }, key)} id={b.id} />;
    case 'links': return <LinksEditor items={p.items as { label: string; url: string }[]} onChange={(items, key) => setP({ items }, key)} id={b.id} />;
    case 'image': return <ImageEditor p={p as BlockProps['image']} setP={setP} ctx={ctx} id={b.id} />;
    default: {
      const Icon = ICONS[b.type];
      const g = groups.find((x) => x.id === p.groupId);
      const db = databases.find((x) => x.id === p.databaseId);
      const summary = b.type === 'database' ? (db ? `${db.title}${p.viewId ? ` · ${db.views.find((v) => v.id === p.viewId)?.name ?? 'view'}` : ''}` : 'Choose a database in the settings panel')
        : b.type === 'subpages' ? 'Lists the pages nested under this page'
          : b.type === 'tasks' ? `${p.mine ? 'My tasks' : g ? `${g.code} tasks` : 'Tasks from all my groups'}${p.includeDone ? ', including completed' : ''}`
            : `${g ? g.code : 'All groups I can see'}${'limit' in p ? ` · up to ${p.limit}` : ''}${'days' in p ? ` · next ${p.days} days` : ''}`;
      return (
        <div className="flex h-full min-h-28 items-center gap-4 rounded-2xl border border-line bg-[repeating-linear-gradient(135deg,transparent_0_10px,rgba(200,100,59,.035)_10px_20px)] bg-surface px-5 py-4 shadow-soft">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Icon className="h-5 w-5" /></span>
          <span className="min-w-0"><span className="block text-sm font-semibold text-ink">{BLOCK_TYPES[b.type].label}</span>
            <span className="block text-xs text-muted">{summary}</span>
            <span className="mt-1 block text-[11px] text-muted/80">Live content — each visitor sees only what they are allowed to see. Use Preview to check it.</span></span>
        </div>
      );
    }
  }
}

function TableEditor({ rows, header, onChange, id }: { rows: string[][]; header: boolean; onChange: (rows: string[][], key?: string | null) => void; id: string }) {
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const set = (i: number, j: number, v: string) => onChange(rows.map((r, a) => (a === i ? Array.from({ length: cols }, (_, b) => (b === j ? v : r[b] ?? '')) : r)), `c:${id}:${i}:${j}`);
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-soft">
      <table className="w-full text-sm">
        <tbody className="divide-y divide-line">{rows.map((r, i) => (
          <tr key={i} className={cn('group/r', header && i === 0 && 'bg-surface-2/70 font-semibold')}>
            {Array.from({ length: cols }, (_, j) => (
              <td key={j} className="border-r border-line p-0 last:border-r-0"><input value={r[j] ?? ''} onChange={(e) => set(i, j, e.target.value)} aria-label={`Row ${i + 1}, column ${j + 1}`} className="w-full min-w-24 bg-transparent px-3 py-2 outline-none focus:bg-primary/5" /></td>
            ))}
            <td className="w-7 p-0"><button type="button" onClick={() => onChange(rows.filter((_, a) => a !== i))} disabled={rows.length <= 1} aria-label={`Remove row ${i + 1}`} className="px-1 text-muted opacity-0 hover:text-danger group-hover/r:opacity-100 disabled:hidden"><X className="h-3.5 w-3.5" /></button></td>
          </tr>
        ))}</tbody>
      </table>
      <div className="flex gap-1 border-t border-line p-1.5">
        <button type="button" className={btn('ghost', 'xs')} onClick={() => onChange([...rows, Array(cols).fill('')])} disabled={rows.length >= 60}><Plus className="h-3 w-3" />Row</button>
        <button type="button" className={btn('ghost', 'xs')} onClick={() => onChange(rows.map((r) => [...Array.from({ length: cols }, (_, b) => r[b] ?? ''), '']))} disabled={cols >= 12}><Plus className="h-3 w-3" />Column</button>
        <button type="button" className={btn('ghost', 'xs')} onClick={() => onChange(rows.map((r) => r.slice(0, cols - 1)))} disabled={cols <= 1}><Minus className="h-3 w-3" />Column</button>
      </div>
    </div>
  );
}

function LinksEditor({ items, onChange, id }: { items: { label: string; url: string }[]; onChange: (items: { label: string; url: string }[], key?: string | null) => void; id: string }) {
  return (
    <div className="space-y-2 rounded-2xl border border-line bg-surface p-3 shadow-soft">
      <div className="flex items-center gap-2 text-sm font-semibold text-ink"><Link2 className="h-4 w-4 text-muted" />Links</div>
      {items.map((it, i) => {
        const bad = it.url && !/^(https?:\/\/|mailto:|\/(?!\/))/i.test(it.url);
        return (
          <div key={i} className="flex gap-1.5">
            <Input value={it.label} onChange={(e) => onChange(items.map((x, a) => (a === i ? { ...x, label: e.target.value } : x)), `l:${id}:${i}`)} placeholder="Label" aria-label="Link label" className="h-8 flex-1 text-sm" />
            <Input value={it.url} onChange={(e) => onChange(items.map((x, a) => (a === i ? { ...x, url: e.target.value } : x)), `u:${id}:${i}`)} placeholder="https://…" aria-label="Link address" aria-invalid={!!bad} className={cn('h-8 flex-[1.4] text-sm', bad && 'border-danger')} />
            <button type="button" onClick={() => onChange(items.filter((_, a) => a !== i))} aria-label="Remove link" className="px-1 text-muted hover:text-danger"><X className="h-3.5 w-3.5" /></button>
          </div>
        );
      })}
      <button type="button" className={btn('ghost', 'xs')} onClick={() => onChange([...items, { label: '', url: 'https://' }])} disabled={items.length >= 40}><Plus className="h-3 w-3" />Add link</button>
      {items.some((it) => it.url && !/^(https?:\/\/|mailto:|\/(?!\/))/i.test(it.url)) && <p className="text-xs text-danger">Links must start with https://, mailto: or / — the page cannot be saved until they do.</p>}
    </div>
  );
}

function ImageEditor({ p, setP, ctx, id }: { p: BlockProps['image']; setP: SetP; ctx: Ctx; id: string }) {
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ id: string; title: string }[]>([]);
  const toast = useToast();
  useEffect(() => {
    if (!q.trim()) { setRes([]); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&kind=file&limit=20`);
      if (r.ok) setRes(((await r.json()).results as { id: string; title: string; kind: string }[]).filter((x) => x.kind === 'file' && /\.(png|jpe?g|gif|webp|avif)$/i.test(x.title)).slice(0, 6));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  const upload = async (f: File) => {
    if (!f.type.startsWith('image/') || f.type === 'image/svg+xml') { toast('error', 'Choose a PNG, JPEG, GIF or WebP image.'); return; }
    setBusy(true);
    const fd = new FormData(); fd.append('files', f);
    if (ctx.groupId) fd.append('group_id', ctx.groupId);
    fd.append('visibility', ['group', 'action', 'private'].includes(ctx.visibility) ? ctx.visibility : ctx.groupId ? 'group' : 'private');
    fd.append('description', 'Image used on a page');
    const r = await fetch('/api/files/upload', { method: 'POST', body: fd });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    const out = (j.results ?? [])[0];
    if (!out?.id) { toast('error', out?.error ?? j.error ?? 'The upload failed.'); return; }
    setP({ fileId: out.id, caption: p.caption || '' });
    toast('success', 'Image uploaded to the repository');
  };
  if (p.fileId) {
    return (
      <figure>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/files/${p.fileId}/download?inline=1`} alt={p.caption} className={cn('w-full rounded-2xl border border-line bg-surface-2', p.fit === 'cover' ? 'object-cover' : 'object-contain')} style={{ height: p.height }} />
        <input value={p.caption} onChange={(e) => setP({ caption: e.target.value }, `cap:${id}`)} placeholder="Add a caption" aria-label="Caption" className="mt-1.5 w-full bg-transparent text-center text-xs text-muted outline-none placeholder:text-muted/60" />
      </figure>
    );
  }
  return (
    <div className="space-y-3 rounded-2xl border-2 border-dashed border-line bg-surface-2/40 p-5 text-center"
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void upload(f); }}>
      <ImageIcon className="mx-auto h-7 w-7 text-muted" />
      <label className={cn(btn('secondary', 'sm'), 'cursor-pointer')}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}Upload an image
        <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} /></label>
      <p className="text-xs text-muted">or drop it here. It is stored in the repository with the same audience as this page.</p>
      <div className="relative mx-auto max-w-sm text-left">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="…or find an image already uploaded" aria-label="Find an uploaded image" className="h-8 text-sm" />
        {res.length > 0 && <ul className="absolute z-20 mt-1 w-full rounded-xl border border-line bg-surface p-1 shadow-lift">{res.map((r) => (
          <li key={r.id}><button type="button" onClick={() => { setP({ fileId: r.id }); setQ(''); }} className="w-full truncate rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2">{r.title}</button></li>))}</ul>}
      </div>
    </div>
  );
}

/* ================================================================ Settings panels */
function Label({ children }: { children: React.ReactNode }) { return <div className="mb-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-muted">{children}</div>; }

function PageSettings({ d, commit }: { d: PageDraft; commit: (fn: (d: PageDraft) => PageDraft, key?: string | null) => void }) {
  return (
    <>
      <div><Label>Icon</Label>
        <div className="grid grid-cols-7 gap-1">
          <button type="button" onClick={() => commit((x) => ({ ...x, icon: null }))} aria-pressed={!d.icon} className={cn('grid h-9 place-items-center rounded-lg border text-xs text-muted transition', !d.icon ? 'border-primary bg-primary/8' : 'border-transparent hover:bg-surface-2')}>None</button>
          {PAGE_ICONS.map((i) => <button key={i} type="button" onClick={() => commit((x) => ({ ...x, icon: i }))} aria-pressed={d.icon === i} aria-label={`Icon ${i}`}
            className={cn('grid h-9 place-items-center rounded-lg border text-lg transition', d.icon === i ? 'border-primary bg-primary/8' : 'border-transparent hover:bg-surface-2')}>{i}</button>)}
        </div>
      </div>
      <div><Label>Cover</Label>
        <div className="grid grid-cols-4 gap-1.5">
          <button type="button" onClick={() => commit((x) => ({ ...x, cover: null }))} aria-pressed={!d.cover} className={cn('h-10 rounded-lg border text-xs text-muted', !d.cover ? 'border-primary ring-2 ring-primary/30' : 'border-line')}>None</button>
          {Object.entries(COVERS).map(([k, c]) => <button key={k} type="button" onClick={() => commit((x) => ({ ...x, cover: k }))} aria-pressed={d.cover === k} aria-label={`${c.label} cover`} title={c.label}
            className={cn('h-10 rounded-lg border border-line transition', d.cover === k && 'ring-2 ring-primary ring-offset-2 ring-offset-surface')} style={{ background: c.css }} />)}
        </div>
      </div>
      <div><Label>Layout width</Label>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">
          {(['narrow', 'normal', 'wide'] as const).map((w) => <button key={w} type="button" onClick={() => commit((x) => ({ ...x, width: w }))} aria-pressed={d.width === w}
            className={cn('rounded-lg py-1.5 text-sm capitalize transition', d.width === w ? 'bg-surface font-medium text-ink shadow-sm' : 'text-muted hover:text-ink')}>{w}</button>)}
        </div>
      </div>
      <p className="rounded-xl bg-surface-2/70 p-3 text-xs leading-relaxed text-muted">Changes are kept as a draft and saved automatically. Members see them only after you <b>Publish</b>. Every published version is kept in the page&apos;s version history.</p>
    </>
  );
}

function BlockSettings({ b, upd, setP, groups, databases, projects, folders, ctx }: {
  b: Block; upd: (fn: (b: Block) => Block, key?: string | null) => void; setP: SetP; ctx: Ctx;
  groups: { id: string; code: string; name: string }[]; databases: { id: string; title: string; views: { id: string; name: string; type: string }[] }[]; projects: Opt[]; folders: Opt[];
}) {
  const p = b.props as Record<string, unknown>;
  const groupSel = (
    <Field label="Show content from">
      <Select value={(p.groupId as string) ?? ''} onChange={(e) => setP({ groupId: e.target.value || null, ...('projectId' in p ? { projectId: null } : {}), ...('folderId' in p ? { folderId: null } : {}) })}>
        <option value="">All groups the visitor can see</option>
        {groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}{g.id === ctx.groupId ? ' (this workspace)' : ''}</option>)}
      </Select>
    </Field>
  );
  const num = (k: string, label: string, min: number, max: number) => (
    <Field label={label}><Input type="number" min={min} max={max} value={p[k] as number} onChange={(e) => setP({ [k]: Math.max(min, Math.min(max, Number(e.target.value) || min)) }, `${k}:${b.id}`)} /></Field>
  );
  return (
    <>
      <div><Label>Width</Label>
        <div className="grid grid-cols-6 gap-1">{WIDTHS.map((w) => (
          <button key={w} type="button" onClick={() => upd((x) => ({ ...x, w }))} aria-pressed={b.w === w} title={`${w} of 12 columns`}
            className={cn('flex h-9 flex-col items-center justify-center gap-0.5 rounded-lg border text-[10px] transition', b.w === w ? 'border-primary bg-primary/8 text-primary' : 'border-line text-muted hover:bg-surface-2')}>
            <span className="h-1.5 rounded-full bg-current" style={{ width: `${(w / 12) * 26 + 4}px` }} />{w === 12 ? 'Full' : `${w}/12`}</button>
        ))}</div>
        <div className="mt-2 flex items-center justify-between text-xs text-muted"><span>Minimum height: {b.h ? `${b.h}px` : 'automatic'}</span>{b.h && <button type="button" className="text-primary hover:underline" onClick={() => upd((x) => ({ ...x, h: null }))}>Reset</button>}</div>
      </div>
      {b.type === 'heading' && <div><Label>Size</Label><div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">{[1, 2, 3].map((l) => (
        <button key={l} type="button" onClick={() => setP({ level: l })} aria-pressed={p.level === l} className={cn('rounded-lg py-1.5 text-sm transition', p.level === l ? 'bg-surface font-semibold text-ink shadow-sm' : 'text-muted')}>{['Large', 'Medium', 'Small'][l - 1]}</button>))}</div></div>}
      {b.type === 'callout' && <>
        <div><Label>Colour</Label><div className="grid grid-cols-4 gap-1">{['info', 'success', 'warning', 'accent'].map((t) => (
          <button key={t} type="button" onClick={() => setP({ tone: t })} aria-pressed={p.tone === t} className={cn('h-9 rounded-lg border text-xs capitalize', TONE_BG[t], p.tone === t && 'ring-2 ring-primary/50')}>{t}</button>))}</div></div>
        <div><Label>Icon</Label><div className="grid grid-cols-8 gap-1">{['', '💡', '⚠️', '✅', '📌', '👋', '🌱', '🔔'].map((i) => (
          <button key={i || 'none'} type="button" onClick={() => setP({ icon: i })} aria-pressed={p.icon === i} aria-label={i || 'No icon'} className={cn('grid h-8 place-items-center rounded-lg border text-base', p.icon === i ? 'border-primary bg-primary/8' : 'border-transparent hover:bg-surface-2')}>{i || <X className="h-3 w-3 text-muted" />}</button>))}</div></div>
      </>}
      {b.type === 'table' && <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={p.header as boolean} onChange={(e) => setP({ header: e.target.checked })} className="accent-[var(--primary)]" />First row is a header</label>}
      {b.type === 'image' && <>
        <div><Label>Fit</Label><div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1">{(['cover', 'contain'] as const).map((f) => (
          <button key={f} type="button" onClick={() => setP({ fit: f })} aria-pressed={p.fit === f} className={cn('rounded-lg py-1.5 text-sm transition', p.fit === f ? 'bg-surface font-medium text-ink shadow-sm' : 'text-muted')}>{f === 'cover' ? 'Fill' : 'Whole image'}</button>))}</div></div>
        {num('height', 'Height (pixels)', 80, 900)}
        {!!p.fileId && <button type="button" className={btn('secondary', 'sm')} onClick={() => setP({ fileId: null })}>Choose another image</button>}
      </>}
      {b.type === 'announcements' && <>{groupSel}{num('limit', 'Number of announcements', 1, 20)}</>}
      {b.type === 'calendar' && <>{groupSel}{num('days', 'Days ahead', 1, 365)}{num('limit', 'Maximum entries', 1, 30)}</>}
      {b.type === 'tasks' && <>
        {groupSel}
        <Field label="Project"><Select value={(p.projectId as string) ?? ''} onChange={(e) => setP({ projectId: e.target.value || null })}>
          <option value="">Any project</option>{projects.filter((x) => !p.groupId || x.groupId === p.groupId).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</Select></Field>
        <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={p.mine as boolean} onChange={(e) => setP({ mine: e.target.checked })} className="accent-[var(--primary)]" />Only the visitor&apos;s own tasks</label>
        <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={p.includeDone as boolean} onChange={(e) => setP({ includeDone: e.target.checked })} className="accent-[var(--primary)]" />Include completed tasks</label>
      </>}
      {b.type === 'documents' && <>
        {groupSel}
        <Field label="Folder"><Select value={(p.folderId as string) ?? ''} onChange={(e) => setP({ folderId: e.target.value || null })}>
          <option value="">Any folder</option>{folders.filter((x) => !p.groupId || x.groupId === p.groupId).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</Select></Field>
        <Field label="Order"><Select value={p.order as string} onChange={(e) => setP({ order: e.target.value })}><option value="updated">Recently updated first</option><option value="title">Alphabetical</option></Select></Field>
        {num('limit', 'Number of items', 1, 30)}
      </>}
      {b.type === 'database' && <>
        <Field label="Database"><Select value={(p.databaseId as string) ?? ''} onChange={(e) => setP({ databaseId: e.target.value || null, viewId: null })}>
          <option value="">Choose…</option>{databases.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</Select></Field>
        {!!p.databaseId && <Field label="View"><Select value={(p.viewId as string) ?? ''} onChange={(e) => setP({ viewId: e.target.value || null })}>
          <option value="">Default view</option>{databases.find((x) => x.id === p.databaseId)?.views.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.type})</option>)}</Select></Field>}
        {num('limit', 'Maximum records', 1, 200)}
        {databases.length === 0 && <p className="text-xs text-muted">No databases yet. Create one under Databases.</p>}
      </>}
      {['text', 'callout'].includes(b.type) && <p className="text-xs leading-relaxed text-muted">Formatting uses Markdown: <code>**bold**</code>, <code>_italic_</code>, <code>- list</code>, <code>1. list</code>, <code>[link](https://…)</code>, <code>## heading</code>. HTML is shown as text.</p>}
    </>
  );
}
