'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Popover as Pop } from 'radix-ui';
import { Check, Pencil, ExternalLink, FileText, Lock, Search, X, Plus, Type, AlignLeft, Hash, Calendar, CheckSquare, CircleDot, Tags, Users, Paperclip, Flag, Link2, Globe, Sigma } from 'lucide-react';
import { Avatar } from '@/components/ui';
import { renderMarkdown } from '@/lib/markdown-core';
import { formatNumber, valueOf, type DateValue, type DbRecord, type Field, type FieldType, type Lookups } from '@/lib/database-model';
import { cn } from '@/lib/utils';

export const FIELD_ICONS: Record<FieldType, React.ComponentType<{ className?: string }>> = {
  text: Type, rich_text: AlignLeft, number: Hash, date: Calendar, checkbox: CheckSquare, select: CircleDot, multi_select: Tags, member: Users,
  file: Paperclip, group: Flag, relation: Link2, url: Globe, formula: Sigma,
};

export function Chip({ label, color, onRemove }: { label: string; color?: string | null; onRemove?: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-xs font-medium"
      style={color ? { background: `${color}1f`, color: `color-mix(in oklab, ${color} 45%, var(--text))`, boxShadow: `inset 0 0 0 1px ${color}33` } : undefined}>
      <span className="truncate">{label}</span>
      {onRemove && <button type="button" onClick={(e) => { e.stopPropagation(); onRemove(); }} aria-label={`Remove ${label}`} className="opacity-60 hover:opacity-100"><X className="h-3 w-3" /></button>}
    </span>
  );
}
const Restricted = () => <span className="inline-flex items-center gap-1 text-xs text-muted" title="You do not have access to this item"><Lock className="h-3 w-3" />restricted</span>;

const fmtDate = (s: string) => { const d = new Date(s.length === 10 ? `${s}T00:00:00` : s); return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
export function dateLabel(v: DateValue | null | undefined) { return v?.start ? `${fmtDate(v.start)}${v.end && v.end !== v.start ? ` → ${fmtDate(v.end)}` : ''}` : ''; }

/** Read-only rendering of a value, as shown in table cells, cards and lists. */
/** `inert` renders links as plain text, for use inside another interactive control (a card or an edit button). */
export function ValueView({ f, r, fields, lk, compact, inert }: { f: Field; r: DbRecord; fields: Field[]; lk: Lookups; compact?: boolean; inert?: boolean }) {
  const v = valueOf(f, r, fields);
  if (v === null || v === undefined || (Array.isArray(v) && !v.length)) return null;
  switch (f.type) {
    case 'text': return <span className="truncate">{String(v)}</span>;
    case 'rich_text': return compact ? <span className="line-clamp-2 text-ink-2">{String(v).replace(/[#*_>`[\]()-]/g, '').slice(0, 300)}</span>
      : <div className="prose-sc max-w-none text-sm" dangerouslySetInnerHTML={{ __html: renderMarkdown(String(v)) }} />;
    case 'number': return <span className="tabular-nums">{formatNumber(f, v)}</span>;
    case 'date': return <span className="whitespace-nowrap">{dateLabel(v as DateValue)}</span>;
    case 'checkbox': return v ? <span className="grid h-4 w-4 place-items-center rounded bg-primary text-primary-fg"><Check className="h-3 w-3" /></span> : null;
    case 'select': { const o = f.options?.find((x) => x.id === v); return o ? <Chip label={o.label} color={o.color} /> : null; }
    case 'multi_select': return <span className="flex flex-wrap gap-1">{(v as string[]).map((id) => { const o = f.options?.find((x) => x.id === id); return o ? <Chip key={id} label={o.label} color={o.color} /> : null; })}</span>;
    case 'member': return <span className="flex flex-wrap gap-1.5">{(v as string[]).map((id) => lk.people[id] ? <span key={id} className="inline-flex items-center gap-1 text-xs"><Avatar id={id} name={lk.people[id]} size={18} />{(!compact || (v as string[]).length === 1) && <span className="truncate">{lk.people[id]}</span>}</span> : <Restricted key={id} />)}</span>;
    case 'group': return <span className="flex flex-wrap gap-1">{(v as string[]).map((id) => lk.groups[id] ? <Chip key={id} label={lk.groups[id].code} color={lk.groups[id].color} /> : <Restricted key={id} />)}</span>;
    case 'file': return <span className="flex flex-wrap gap-1">{(v as string[]).map((id) => lk.files[id]
      ? inert ? <span key={id} className="inline-flex max-w-[12rem] items-center gap-1 truncate rounded-md bg-surface-2 px-1.5 py-0.5 text-xs text-ink"><FileText className="h-3 w-3 shrink-0" /><span className="truncate">{lk.files[id]}</span></span>
      : <Link key={id} href={`/files/${id}`} onClick={(e) => e.stopPropagation()} className="inline-flex max-w-[12rem] items-center gap-1 truncate rounded-md bg-surface-2 px-1.5 py-0.5 text-xs text-ink hover:underline"><FileText className="h-3 w-3 shrink-0" /><span className="truncate">{lk.files[id]}</span></Link>
      : <Restricted key={id} />)}</span>;
    case 'relation': return <span className="flex flex-wrap gap-1">{(v as string[]).map((id) => lk.records[id] ? <span key={id} className="inline-flex max-w-[12rem] items-center gap-1 truncate rounded-md border border-line px-1.5 py-0.5 text-xs"><Link2 className="h-3 w-3 shrink-0 text-muted" />{lk.records[id]}</span> : <Restricted key={id} />)}</span>;
    case 'url': {
      const s = String(v); const doi = s.match(/doi\.org\/(10\..+)$/i);
      if (inert) return <span className="inline-flex max-w-full items-center gap-1 truncate text-primary">{doi ? `doi:${doi[1]}` : s.replace(/^https?:\/\//, '')}</span>;
      return <a href={s} target="_blank" rel="noopener noreferrer nofollow" onClick={(e) => e.stopPropagation()} className="inline-flex max-w-full items-center gap-1 truncate text-primary hover:underline">{doi ? `doi:${doi[1]}` : s.replace(/^https?:\/\//, '')}<ExternalLink className="h-3 w-3 shrink-0" /></a>;
    }
    case 'formula': return v === '#ERROR' ? <span className="text-xs text-danger" title="The formula could not be calculated">#ERROR</span>
      : <span className="tabular-nums text-ink-2">{typeof v === 'number' ? v.toLocaleString('en-GB', { maximumFractionDigits: 2 }) : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : Array.isArray(v) ? v.join(', ') : String(v)}</span>;
  }
}

/* ------------------------------------------------------------------ pickers */
function useRemote<T>(url: (q: string) => string | null, pick: (j: unknown) => T[], q: string) {
  const [res, setRes] = useState<T[]>([]);
  useEffect(() => {
    const u = url(q); if (!u) { setRes([]); return; }
    let live = true;
    const t = setTimeout(async () => { const r = await fetch(u); if (r.ok && live) setRes(pick(await r.json())); }, 180);
    return () => { live = false; clearTimeout(t); };
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return res;
}

type Opt = { id: string; label: string; color?: string | null; sub?: string };
type Remote = { url: (q: string) => string | null; pick: (j: unknown) => Opt[] };
function MultiPicker({ selected, onChange, options, remote, placeholder, render, onSeen }: {
  selected: string[]; onChange: (ids: string[]) => void; options: Opt[]; remote?: Remote; placeholder: string; render?: (id: string) => React.ReactNode; onSeen?: (o: Opt[]) => void;
}) {
  const [q, setQ] = useState('');
  const remoteRes = useRemote<Opt>(remote?.url ?? (() => null), remote?.pick ?? (() => []), q);
  useEffect(() => { if (remoteRes.length) onSeen?.(remoteRes); }, [remoteRes]); // eslint-disable-line react-hooks/exhaustive-deps
  const search = !!remote;
  const list = (search ? remoteRes : options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()))).slice(0, 30);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <div className="w-72">
      {selected.length > 0 && <div className="flex flex-wrap gap-1 border-b border-line p-2">{selected.map((id) => <span key={id} className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-xs">{render ? render(id) : options.find((o) => o.id === id)?.label ?? id}
        <button type="button" onClick={() => toggle(id)} aria-label="Remove" className="text-muted hover:text-danger"><X className="h-3 w-3" /></button></span>)}</div>}
      <div className="flex items-center gap-2 border-b border-line px-2.5"><Search className="h-3.5 w-3.5 text-muted" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-9 flex-1 bg-transparent text-sm outline-none" /></div>
      <ul className="max-h-64 overflow-y-auto p-1">
        {list.length === 0 && <li className="px-2 py-3 text-center text-xs text-muted">{search && !q ? 'Type to search' : 'Nothing found'}</li>}
        {list.map((o) => (
          <li key={o.id}><button type="button" onClick={() => toggle(o.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2">
            <span className={cn('grid h-4 w-4 shrink-0 place-items-center rounded border', selected.includes(o.id) ? 'border-primary bg-primary text-primary-fg' : 'border-line-strong')}>{selected.includes(o.id) && <Check className="h-3 w-3" />}</span>
            {o.color ? <Chip label={o.label} color={o.color} /> : <span className="min-w-0 flex-1 truncate">{o.label}</span>}
            {o.sub && <span className="ml-auto truncate text-xs text-muted">{o.sub}</span>}
          </button></li>
        ))}
      </ul>
    </div>
  );
}

/** Editor for one value. `onCommit` sends the new value; text-like fields commit on blur or Enter. */
export function ValueEditor({ f, value, lk, groups, relationOptions, onCommit, onCancel, autoFocus, addOption, inline }: {
  f: Field; value: unknown; lk: Lookups; groups: { id: string; code: string; color: string }[]; relationOptions: { id: string; title: string }[];
  onCommit: (v: unknown, lookups?: Partial<Lookups>) => void; onCancel?: () => void; autoFocus?: boolean; addOption?: (label: string) => string | null; inline?: boolean;
}) {
  const [txt, setTxt] = useState(() => (f.type === 'number' ? (value ?? '') : f.type === 'text' || f.type === 'url' || f.type === 'rich_text' ? (value ?? '') : '') as string | number);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  const cls = cn('w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20', inline && 'border-transparent bg-transparent px-1 py-0.5 focus:bg-surface');
  const key = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && f.type !== 'rich_text') { e.preventDefault(); (e.target as HTMLElement).blur(); } if (e.key === 'Escape') { onCancel?.(); } };
  switch (f.type) {
    case 'text': case 'url':
      return <input ref={ref} value={txt as string} onChange={(e) => setTxt(e.target.value)} onBlur={() => { if ((txt || null) !== (value ?? null)) onCommit(txt || null); }} onKeyDown={key} placeholder={f.type === 'url' ? 'https://… or 10.xxxx/…' : 'Empty'} aria-label={f.name} className={cls} />;
    case 'rich_text':
      return <textarea ref={ref} value={txt as string} onChange={(e) => setTxt(e.target.value)} onBlur={() => { if ((txt || null) !== (value ?? null)) onCommit(txt || null); }} onKeyDown={key} rows={5} placeholder="Markdown supported" aria-label={f.name} className={cn(cls, 'min-h-28 resize-y')} />;
    case 'number':
      return <input ref={ref} type="number" step="any" value={txt} onChange={(e) => setTxt(e.target.value)} onBlur={() => { const n = txt === '' ? null : Number(txt); if (n !== (value ?? null)) onCommit(n); }} onKeyDown={key} aria-label={f.name} className={cn(cls, 'tabular-nums')} />;
    case 'checkbox':
      return <input type="checkbox" checked={value === true} onChange={(e) => onCommit(e.target.checked)} aria-label={f.name} className="h-4 w-4 accent-[var(--primary)]" />;
    case 'date': {
      const d = (value as DateValue | null) ?? null;
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <input ref={ref} type="date" value={d?.start?.slice(0, 10) ?? ''} onChange={(e) => onCommit(e.target.value ? { start: e.target.value, end: d?.end } : null)} aria-label={`${f.name} start`} className={cn(cls, 'w-auto')} />
          {f.withEnd && <><span className="text-muted">→</span><input type="date" value={d?.end?.slice(0, 10) ?? ''} min={d?.start?.slice(0, 10)} disabled={!d?.start} onChange={(e) => onCommit({ start: d!.start, end: e.target.value || null })} aria-label={`${f.name} end`} className={cn(cls, 'w-auto')} /></>}
          {d && <button type="button" onClick={() => onCommit(null)} className="text-xs text-muted hover:text-danger">Clear</button>}
        </div>
      );
    }
    case 'select': {
      const [q, setQ] = [txt as string, (s: string) => setTxt(s)];
      const opts = (f.options ?? []).filter((o) => o.label.toLowerCase().includes(String(q).toLowerCase()));
      return (
        <div className="w-64">
          <div className="flex items-center gap-2 border-b border-line px-2.5"><Search className="h-3.5 w-3.5 text-muted" /><input ref={ref} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find or create an option" aria-label="Find an option" className="h-9 flex-1 bg-transparent text-sm outline-none"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (opts[0]) onCommit(opts[0].id); else if (q && addOption) { const id = addOption(q); if (id) onCommit(id); } } }} /></div>
          <ul className="max-h-64 overflow-y-auto p-1">
            {value != null && <li><button type="button" onClick={() => onCommit(null)} className="w-full rounded-lg px-2 py-1.5 text-left text-xs text-muted hover:bg-surface-2">Clear</button></li>}
            {opts.map((o) => <li key={o.id}><button type="button" onClick={() => onCommit(o.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2"><Chip label={o.label} color={o.color} />{value === o.id && <Check className="ml-auto h-3.5 w-3.5 text-primary" />}</button></li>)}
            {q && !opts.some((o) => o.label.toLowerCase() === String(q).toLowerCase()) && addOption && (
              <li><button type="button" onClick={() => { const id = addOption(String(q)); if (id) onCommit(id); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-primary hover:bg-surface-2"><Plus className="h-3.5 w-3.5" />Create “{q}”</button></li>
            )}
          </ul>
        </div>
      );
    }
    case 'multi_select':
      return <MultiPicker selected={(value as string[]) ?? []} onChange={(ids) => onCommit(ids.length ? ids : null)} options={(f.options ?? []).map((o) => ({ id: o.id, label: o.label, color: o.color }))} placeholder="Find an option" />;
    case 'group':
      return <MultiPicker selected={(value as string[]) ?? []} onChange={(ids) => onCommit(ids.length ? ids : null, { groups: Object.fromEntries(groups.filter((g) => ids.includes(g.id)).map((g) => [g.id, { code: g.code, color: g.color }])) })}
        options={groups.map((g) => ({ id: g.id, label: g.code, color: g.color }))} placeholder="Find a group" render={(id) => lk.groups[id]?.code ?? groups.find((g) => g.id === id)?.code ?? '—'} />;
    case 'relation':
      return <MultiPicker selected={(value as string[]) ?? []} onChange={(ids) => onCommit(ids.length ? ids : null, { records: Object.fromEntries(relationOptions.filter((x) => ids.includes(x.id)).map((x) => [x.id, x.title])) })}
        options={relationOptions.map((x) => ({ id: x.id, label: x.title }))} placeholder="Find a record" render={(id) => lk.records[id] ?? relationOptions.find((x) => x.id === id)?.title ?? 'restricted'} />;
    case 'member': return <RemotePicker value={(value as string[]) ?? []} known={lk.people} remote={PEOPLE} field="people" placeholder="Search people" onCommit={onCommit} />;
    case 'file': return <RemotePicker value={(value as string[]) ?? []} known={lk.files} remote={FILES} field="files" placeholder="Search the repository" onCommit={onCommit} />;
    case 'formula': return <span className="text-xs text-muted">Calculated automatically</span>;
  }
}

const PEOPLE: Remote = { url: (s) => `/api/people?q=${encodeURIComponent(s)}`, pick: (j) => ((j as { people?: { id: string; name: string; institution: string | null }[] }).people ?? []).map((p) => ({ id: p.id, label: p.name, sub: p.institution ?? undefined })) };
const FILES: Remote = { url: (s) => (s ? `/api/search?q=${encodeURIComponent(s)}&kind=file&limit=15` : null), pick: (j) => ((j as { results?: { id: string; title: string; kind: string }[] }).results ?? []).filter((x) => x.kind === 'file').map((x) => ({ id: x.id, label: x.title })) };

function RemotePicker({ value, known, remote, placeholder, field, onCommit }: { value: string[]; known: Record<string, string>; remote: Remote; placeholder: string; field: 'people' | 'files'; onCommit: (v: unknown, l?: Partial<Lookups>) => void }) {
  const [names, setNames] = useState<Record<string, string>>({});
  return <MultiPicker selected={value} placeholder={placeholder} remote={remote} options={[]} onSeen={(o) => setNames((n) => ({ ...n, ...Object.fromEntries(o.map((r) => [r.id, r.label])) }))}
    render={(id) => known[id] ?? names[id] ?? 'restricted'}
    onChange={(ids) => onCommit(ids.length ? ids : null, { [field]: Object.fromEntries(ids.map((id) => [id, known[id] ?? names[id] ?? ''])) })} />;
}

/** A cell that shows a value and opens the right editor: inline for text, a popover for pickers. */
export function EditableCell({ f, r, fields, lk, editable, groups, relationOptions, onCommit, addOption, className }: {
  f: Field; r: DbRecord; fields: Field[]; lk: Lookups; editable: boolean; groups: { id: string; code: string; color: string }[]; relationOptions: { id: string; title: string }[];
  onCommit: (v: unknown, l?: Partial<Lookups>) => void; addOption?: (label: string) => string | null; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const display = <ValueView f={f} r={r} fields={fields} lk={lk} compact inert />;
  const v = r.values[f.id];
  // A cell holding a link shows the link itself and a separate edit button, so controls are never nested.
  const hasLink = (f.type === 'url' && !!v) || (f.type === 'file' && Array.isArray(v) && v.length > 0);
  const linkView = hasLink ? <ValueView f={f} r={r} fields={fields} lk={lk} compact /> : null;
  const pencil = (props: React.ComponentProps<'button'>) => (
    <button type="button" aria-label={`Edit ${f.name}`} {...props}
      className="ml-auto grid h-6 w-6 shrink-0 place-items-center rounded-sm text-muted opacity-0 transition-opacity hover:bg-surface-2 hover:text-ink focus-visible:opacity-100 group-hover/cell:opacity-100"><Pencil className="h-3 w-3" /></button>
  );
  if (!editable || f.type === 'formula') return <div className={cn('flex min-h-8 items-center overflow-hidden px-2 py-1 text-sm', className)}><ValueView f={f} r={r} fields={fields} lk={lk} compact /></div>;
  if (f.type === 'checkbox') return <div className={cn('flex min-h-8 items-center px-2', className)}><ValueEditor f={f} value={r.values[f.id]} lk={lk} groups={groups} relationOptions={relationOptions} onCommit={onCommit} /></div>;
  if (['text', 'number', 'url'].includes(f.type)) {
    return editing
      ? <div className={cn('px-1 py-0.5', className)}><ValueEditor f={f} value={r.values[f.id]} lk={lk} groups={groups} relationOptions={relationOptions} autoFocus inline onCancel={() => setEditing(false)} onCommit={(v) => { setEditing(false); onCommit(v); }} /></div>
      : hasLink
        ? <div className={cn('group/cell flex min-h-8 w-full items-center gap-1 overflow-hidden px-2 py-1 text-sm', className)} onDoubleClick={() => setEditing(true)}>{linkView}{pencil({ onClick: () => setEditing(true) })}</div>
        : <button type="button" onClick={() => setEditing(true)} onFocus={() => setEditing(true)} className={cn('flex min-h-8 w-full items-center overflow-hidden px-2 py-1 text-left text-sm hover:bg-primary/5', className)}><span className="sr-only">Edit {f.name}: </span>{display}</button>;
  }
  return (
    <Pop.Root open={open} onOpenChange={setOpen}>
      {hasLink ? (
        <Pop.Anchor asChild>
          <div className={cn('group/cell flex min-h-8 w-full items-center gap-1 overflow-hidden px-2 py-1 text-sm', className)}>{linkView}<Pop.Trigger asChild>{pencil({})}</Pop.Trigger></div>
        </Pop.Anchor>
      ) : (
        <Pop.Trigger asChild>
          <button type="button" className={cn('flex min-h-8 w-full items-center overflow-hidden px-2 py-1 text-left text-sm hover:bg-primary/5', className)}><span className="sr-only">Edit {f.name}: </span>{display}</button>
        </Pop.Trigger>
      )}
      <Pop.Portal>
        <Pop.Content align="start" sideOffset={4} className="z-50 rounded-xl border border-line bg-surface p-1 shadow-lift animate-pop" onOpenAutoFocus={(e) => e.preventDefault()}>
          <div className={cn(['date', 'rich_text'].includes(f.type) && 'p-2', f.type === 'rich_text' && 'w-96')}>
            <ValueEditor f={f} value={r.values[f.id]} lk={lk} groups={groups} relationOptions={relationOptions} autoFocus addOption={addOption}
              onCommit={(v, l) => { onCommit(v, l); if (['select', 'date', 'rich_text'].includes(f.type)) setOpen(false); }} onCancel={() => setOpen(false)} />
          </div>
        </Pop.Content>
      </Pop.Portal>
    </Pop.Root>
  );
}
