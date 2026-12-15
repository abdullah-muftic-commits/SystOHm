'use client';
import { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, EyeOff, Filter as FilterIcon, GripVertical, Maximize2, Pencil, Plus, CalendarDays } from 'lucide-react';
import { Menu, MenuItem, MenuSeparator } from '@/components/ui-client';
import { btn } from '@/components/ui';
import { TITLE_FIELD, opsFor, valueOf, type DateValue, type DbRecord, type Field } from '@/lib/database-model';
import { cn } from '@/lib/utils';
import { Chip, EditableCell, FIELD_ICONS, ValueView } from './cells';
import type { DbCtx, Grouped } from './ctx';

/* ------------------------------------------------------------------ helpers */
const DAY = 86_400_000;
export const dayNum = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
export const dayStr = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
const todayNum = () => { const d = new Date(); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); };
const titleOf = (r: DbRecord) => String(r.values[TITLE_FIELD] ?? '') || 'Untitled';
const defaultWidth = (f: Field) => (f.id === TITLE_FIELD ? 280 : f.type === 'checkbox' ? 110 : f.type === 'number' ? 130 : f.type === 'date' ? 190 : f.type === 'rich_text' ? 260 : 180);

function shiftDate(v: DateValue, delta: number, endDelta = delta): DateValue {
  const s = dayStr(dayNum(v.start) + delta);
  return v.end ? { start: s, end: dayStr(dayNum(v.end) + endDelta) } : { start: s };
}

function GroupHeader({ g, field, open, onToggle, onAdd }: { g: Grouped[number]; field?: Field; open: boolean; onToggle: () => void; onAdd?: () => void }) {
  return (
    <div className="flex items-center gap-2 py-2">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex items-center gap-1.5 rounded-md px-1 text-sm font-medium text-ink hover:bg-surface-2">
        <ChevronDown className={cn('h-4 w-4 text-muted transition-transform', !open && '-rotate-90')} />
        {g.color ? <Chip label={g.label} color={g.color} /> : <span className={cn(!g.key && 'text-muted')}>{g.label}</span>}
        <span className="text-xs tabular-nums text-muted">{g.records.length}</span>
      </button>
      {onAdd && field && <button type="button" onClick={onAdd} className="rounded-md p-1 text-muted opacity-60 hover:bg-surface-2 hover:opacity-100" aria-label={`New record in ${g.label}`}><Plus className="h-3.5 w-3.5" /></button>}
    </div>
  );
}

/** Values to pre-fill when creating a record inside a group, so it lands where it was created. */
export function groupValue(f: Field | undefined, key: string): Record<string, unknown> {
  if (!f || !key) return {};
  if (f.type === 'select') return { [f.id]: key };
  if (f.type === 'checkbox') return { [f.id]: key === 'true' };
  return {};
}

/* ------------------------------------------------------------------ table */
export function TableView({ ctx, records, groups }: { ctx: DbCtx; records: DbRecord[]; groups: Grouped | null }) {
  const { view, shown, editable } = ctx;
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<{ id: string; over: string | null; after: boolean } | null>(null);
  const w = (f: Field) => widths[f.id] ?? view.widths?.[f.id] ?? defaultWidth(f);
  const canReorder = editable && !view.sorts.length && !groups && !ctx.compact;
  const groupField = ctx.fields.find((f) => f.id === view.groupBy);
  const total = (editable ? 36 : 0) + shown.reduce((s, f) => s + w(f), 0) + 40;

  const startResize = (f: Field, e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX, w0 = w(f);
    let last = w0;
    const mv = (ev: PointerEvent) => { last = Math.max(60, Math.min(800, w0 + ev.clientX - x0)); setWidths((s) => ({ ...s, [f.id]: last })); };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); if (last !== w0) ctx.updateView({ widths: { ...(view.widths ?? {}), [f.id]: last } }); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };

  const allIds = records.map((r) => r.id);
  const allSel = allIds.length > 0 && allIds.every((id) => ctx.selected.has(id));

  const header = (
    <div role="row" className="sticky top-0 z-10 flex border-b border-line bg-surface-2/95 text-xs font-medium text-muted backdrop-blur">
      {editable && <div role="columnheader" className="flex w-9 shrink-0 items-center justify-center"><input type="checkbox" aria-label="Select all records" checked={allSel} onChange={() => ctx.setSelected(allSel ? new Set() : new Set(allIds))} className="h-3.5 w-3.5 accent-[var(--primary)]" /></div>}
      {shown.map((f) => {
        const Icon = FIELD_ICONS[f.type]; const sort = view.sorts.find((s) => s.fieldId === f.id);
        return (
          <div role="columnheader" key={f.id} style={{ width: w(f) }} className="group/h relative shrink-0 border-r border-line/60 last:border-r-0">
            <Menu align="start" trigger={
              <button type="button" className="flex h-9 w-full items-center gap-1.5 px-2 text-left hover:bg-surface-3/60" title={f.description || undefined}>
                <Icon className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{f.name}</span>
                {sort && (sort.dir === 'asc' ? <ArrowUp className="h-3 w-3 text-primary" /> : <ArrowDown className="h-3 w-3 text-primary" />)}
              </button>}>
              <MenuItem icon={<ArrowUp />} onSelect={() => ctx.updateView({ sorts: [{ fieldId: f.id, dir: 'asc' }] })}>Sort ascending</MenuItem>
              <MenuItem icon={<ArrowDown />} onSelect={() => ctx.updateView({ sorts: [{ fieldId: f.id, dir: 'desc' }] })}>Sort descending</MenuItem>
              <MenuItem icon={<FilterIcon />} onSelect={() => ctx.updateView({ filters: [...view.filters, { fieldId: f.id, op: opsFor(f.type)[0].op, value: null }] })}>Filter by this field</MenuItem>
              {f.id !== TITLE_FIELD && <MenuItem icon={<EyeOff />} onSelect={() => ctx.updateView({ visible: shown.filter((x) => x.id !== f.id).map((x) => x.id) })}>Hide in this view</MenuItem>}
              {ctx.canSchema && ctx.editField && <><MenuSeparator /><MenuItem icon={<Pencil />} onSelect={() => ctx.editField!(f.id)}>Edit field…</MenuItem></>}
            </Menu>
            {!ctx.compact && <div role="separator" aria-orientation="vertical" aria-label={`Resize ${f.name}`} onPointerDown={(e) => startResize(f, e)} onDoubleClick={() => { setWidths((s) => { const n = { ...s }; delete n[f.id]; return n; }); const nw = { ...(view.widths ?? {}) }; delete nw[f.id]; ctx.updateView({ widths: nw }); }}
              className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize opacity-0 transition group-hover/h:opacity-100"><div className="mx-auto h-full w-0.5 bg-primary/60" /></div>}
          </div>
        );
      })}
      <div role="columnheader" className="w-10 shrink-0"><span className="sr-only">Actions</span></div>
    </div>
  );

  const row = (r: DbRecord, i: number, list: DbRecord[]) => (
    <div role="row" key={r.id} draggable={canReorder} data-rec={r.id}
      onDragStart={(e) => { e.dataTransfer.setData('text/x-record', r.id); e.dataTransfer.effectAllowed = 'move'; setDrag({ id: r.id, over: null, after: false }); }}
      onDragOver={(e) => { if (!drag) return; e.preventDefault(); const b = e.currentTarget.getBoundingClientRect(); setDrag({ ...drag, over: r.id, after: e.clientY > b.top + b.height / 2 }); }}
      onDrop={(e) => {
        e.preventDefault(); if (!drag || drag.id === r.id) { setDrag(null); return; }
        const rest = list.filter((x) => x.id !== drag.id); const idx = rest.findIndex((x) => x.id === r.id) + (drag.after ? 1 : 0);
        ctx.move(drag.id, rest[idx]?.id ?? null, rest[idx - 1]?.id ?? null); setDrag(null);
      }}
      onDragEnd={() => setDrag(null)}
      className={cn('group/r relative flex border-b border-line/70 bg-surface transition-colors hover:bg-surface-2/50', ctx.selected.has(r.id) && 'bg-primary/5', drag?.id === r.id && 'opacity-40',
        drag?.over === r.id && (drag.after ? 'shadow-[inset_0_-2px_0_var(--primary)]' : 'shadow-[inset_0_2px_0_var(--primary)]'))}>
      {editable && (
        <div role="cell" className="flex w-9 shrink-0 items-center justify-center gap-0.5">
          {canReorder && <GripVertical className="absolute -left-0.5 h-3.5 w-3.5 cursor-grab text-muted opacity-0 group-hover/r:opacity-100" aria-hidden />}
          <input type="checkbox" aria-label={`Select ${titleOf(r)}`} checked={ctx.selected.has(r.id)} onChange={() => { const s = new Set(ctx.selected); if (s.has(r.id)) s.delete(r.id); else s.add(r.id); ctx.setSelected(s); }} className="h-3.5 w-3.5 accent-[var(--primary)]" />
        </div>
      )}
      {shown.map((f) => (
        <div role="cell" key={f.id} style={{ width: w(f) }} className={cn('relative min-w-0 shrink-0 border-r border-line/50 last:border-r-0', f.id === TITLE_FIELD && 'font-medium')}>
          <EditableCell f={f} r={r} fields={ctx.fields} lk={ctx.lk} editable={editable} groups={ctx.groups} relationOptions={ctx.relationOptions(f)}
            addOption={ctx.canSchema ? (l) => ctx.addOption(f.id, l) : undefined} onCommit={(v, l) => ctx.commit(r.id, f.id, v, l)} />
          {f.id === TITLE_FIELD && <button type="button" onClick={() => ctx.open(r.id)} aria-label={`Open ${titleOf(r)}`}
            className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 text-[11px] text-muted opacity-0 shadow-sm transition hover:text-ink focus:opacity-100 group-hover/r:opacity-100"><Maximize2 className="h-3 w-3" />Open</button>}
        </div>
      ))}
      <div role="cell" className="w-10 shrink-0" />
    </div>
  );

  const footer = (list: DbRecord[], values: Record<string, unknown> = {}) => (
    <div role="row" className="flex border-b border-line/70">
      {editable && <div className="w-9 shrink-0" aria-hidden />}
      {editable
        ? <div role="cell" className="flex flex-1"><button type="button" onClick={() => ctx.create(values, list.at(-1)?.id ?? null)} className="flex h-9 flex-1 items-center gap-1.5 px-2 text-sm text-muted hover:bg-surface-2 hover:text-ink"><Plus className="h-4 w-4" />New record</button></div>
        : <div role="cell" className="h-2 flex-1" />}
    </div>
  );

  const sums = (list: DbRecord[]) => shown.some((f) => f.type === 'number' && f.numberFormat !== 'raw') && (
    <div role="row" className="flex text-xs text-muted">
      {editable && <div role="cell" className="w-9 shrink-0" />}
      {shown.map((f) => {
        if (f.type !== 'number' || f.numberFormat === 'raw') return <div role="cell" key={f.id} style={{ width: w(f) }} className="shrink-0" />;
        const nums = list.map((r) => r.values[f.id]).filter((v): v is number => typeof v === 'number');
        return <div role="cell" key={f.id} style={{ width: w(f) }} className="shrink-0 px-2 py-1.5 text-right tabular-nums">{nums.length ? <><span className="mr-1 text-[10px] uppercase tracking-wide">Sum</span>{nums.reduce((a, b) => a + b, 0).toLocaleString('en-GB', { maximumFractionDigits: 2 })}</> : null}</div>;
      })}
    </div>
  );

  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-surface">
      <div role="table" aria-label={view.name} aria-rowcount={records.length} style={{ minWidth: total }}>
        {header}
        {groups ? groups.map((g) => (
          <div key={g.key || '_none'} role="rowgroup" className="border-b border-line">
            <div role="row" className="sticky left-0 px-2"><div role="cell"><GroupHeader g={g} field={groupField} open={!closed.has(g.key)} onToggle={() => setClosed((s) => { const n = new Set(s); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}
              onAdd={editable && groupField && ['select', 'checkbox'].includes(groupField.type) ? () => ctx.create(groupValue(groupField, g.key)) : undefined} /></div></div>
            {!closed.has(g.key) && <>{g.records.map((r, i) => row(r, i, g.records))}{sums(g.records)}</>}
          </div>
        )) : <>{records.map((r, i) => row(r, i, records))}{!ctx.compact || editable ? footer(records) : null}{sums(records)}</>}
        {groups && editable && footer(records)}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ board */
/** Values that mean little without their field name on a card. */
const LABELLED = ['number', 'formula', 'checkbox', 'text', 'date'];
export function BoardView({ ctx, groups }: { ctx: DbCtx; groups: Grouped }) {
  const gf = ctx.fields.find((f) => f.id === ctx.view.groupBy);
  const canDrag = ctx.editable && !!gf && ['select', 'checkbox'].includes(gf.type);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ col: string; before: string | null } | null>(null);
  const others = ctx.shown.filter((f) => f.id !== TITLE_FIELD && f.id !== gf?.id);
  const drop = (g: Grouped[number]) => {
    if (!drag || !gf) return;
    const r = groups.flatMap((x) => x.records).find((x) => x.id === drag);
    if (!r) return;
    const cur = gf.type === 'checkbox' ? String(r.values[gf.id] === true) : String(r.values[gf.id] ?? '');
    if (cur !== g.key) ctx.commit(drag, gf.id, gf.type === 'checkbox' ? g.key === 'true' : g.key || null);
    if (!ctx.view.sorts.length && over) {
      const col = g.records.filter((x) => x.id !== drag);
      const idx = over.before ? col.findIndex((x) => x.id === over.before) : col.length;
      ctx.move(drag, col[idx]?.id ?? null, col[idx - 1]?.id ?? null);
    }
    setDrag(null); setOver(null);
  };
  return (
    <div className="flex gap-3 overflow-x-auto pb-3">
      {groups.map((g) => (
        <section key={g.key || '_none'} aria-label={g.label}
          onDragOver={(e) => { if (drag && canDrag) { e.preventDefault(); if (over?.col !== g.key) setOver({ col: g.key, before: null }); } }}
          onDrop={(e) => { e.preventDefault(); drop(g); }}
          className={cn('flex w-72 shrink-0 flex-col rounded-2xl border border-transparent bg-surface-2/60 p-2 transition-colors', over?.col === g.key && drag && 'border-primary/40 bg-primary/5')}>
          <header className="mb-2 flex items-center gap-2 px-1">
            {g.color ? <Chip label={g.label} color={g.color} /> : <span className="text-sm font-medium text-ink-2">{g.label}</span>}
            <span className="text-xs tabular-nums text-muted">{g.records.length}</span>
            {ctx.editable && <button type="button" onClick={() => ctx.create(groupValue(gf, g.key), g.records.at(-1)?.id ?? null)} className="ml-auto rounded-md p-1 text-muted hover:bg-surface-3 hover:text-ink" aria-label={`New record in ${g.label}`}><Plus className="h-4 w-4" /></button>}
          </header>
          <ol className="flex min-h-16 flex-col gap-2">
            {g.records.map((r) => (
              <li key={r.id} draggable={canDrag}
                onDragStart={(e) => { e.dataTransfer.setData('text/x-record', r.id); e.dataTransfer.effectAllowed = 'move'; setDrag(r.id); }}
                onDragOver={(e) => { if (!drag) return; e.preventDefault(); e.stopPropagation(); const b = e.currentTarget.getBoundingClientRect(); const after = e.clientY > b.top + b.height / 2; const i = g.records.findIndex((x) => x.id === r.id); setOver({ col: g.key, before: after ? g.records[i + 1]?.id ?? null : r.id }); }}
                onDragEnd={() => { setDrag(null); setOver(null); }}
                className={cn('relative', drag === r.id && 'opacity-40')}>
                {over?.col === g.key && over.before === r.id && drag && drag !== r.id && <div className="absolute -top-1.5 left-1 right-1 h-0.5 rounded bg-primary" />}
                <button type="button" onClick={() => ctx.open(r.id)} className={cn('w-full rounded-xl border border-line bg-surface p-3 text-left shadow-sm transition hover:border-line-strong hover:shadow-md', canDrag && 'cursor-grab active:cursor-grabbing')}>
                  <div className="text-sm font-medium text-ink">{titleOf(r)}</div>
                  {others.length > 0 && <div className="mt-2 flex flex-col gap-1.5 text-xs">{others.map((f) => { const v = valueOf(f, r, ctx.fields); if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || v === false) return null; return <div key={f.id} className="flex min-w-0 items-center gap-1.5 overflow-hidden" title={f.name}>{LABELLED.includes(f.type) && <span className="shrink-0 text-muted">{f.name}</span>}<ValueView f={f} r={r} fields={ctx.fields} lk={ctx.lk} compact inert /></div>; })}</div>}
                </button>
              </li>
            ))}
            {over?.col === g.key && over.before === null && drag && <li aria-hidden className="h-0.5 rounded bg-primary" />}
          </ol>
        </section>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ calendar */
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function CalendarView({ ctx, records, dateField }: { ctx: DbCtx; records: DbRecord[]; dateField: Field }) {
  const t = todayNum();
  const [month, setMonth] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [drag, setDrag] = useState<string | null>(null);
  const [overDay, setOverDay] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const first = Math.round(Date.UTC(month.y, month.m, 1) / DAY);
  const start = first - ((new Date(first * DAY).getUTCDay() + 6) % 7);
  const days = Array.from({ length: 42 }, (_, i) => start + i);
  const dated = records.map((r) => ({ r, d: r.values[dateField.id] as DateValue | undefined })).filter((x) => x.d?.start);
  const undated = records.length - dated.length;
  const onDay = (n: number) => dated.filter(({ d }) => { const s = dayNum(d!.start), e = d!.end ? dayNum(d!.end) : s; return s <= n && n <= e; });
  const label = new Date(Date.UTC(month.y, month.m, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const go = (delta: number) => setMonth(({ y, m }) => { const d = new Date(Date.UTC(y, m + delta, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  return (
    <div className="rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <h3 className="font-display text-base font-semibold text-ink">{label}</h3>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" className={btn('ghost', 'icon-sm')} onClick={() => go(-1)} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" className={btn('secondary', 'xs')} onClick={() => { const d = new Date(); setMonth({ y: d.getFullYear(), m: d.getMonth() }); }}>Today</button>
          <button type="button" className={btn('ghost', 'icon-sm')} onClick={() => go(1)} aria-label="Next month"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
      <div className="grid grid-cols-7 border-b border-line text-center text-[11px] font-medium uppercase tracking-wide text-muted">{WEEKDAYS.map((d) => <div key={d} className="py-1.5">{d}</div>)}</div>
      <div className="grid grid-cols-7" role="grid" aria-label={`${label} calendar`}>
        {days.map((n) => {
          const list = onDay(n); const inMonth = new Date(n * DAY).getUTCMonth() === month.m; const max = expanded === n ? 99 : 3;
          return (
            <div key={n} role="gridcell" aria-label={new Date(n * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}
              onDragOver={(e) => { if (drag) { e.preventDefault(); setOverDay(n); } }}
              onDrop={(e) => {
                e.preventDefault(); const rec = records.find((x) => x.id === drag); const d = rec?.values[dateField.id] as DateValue | undefined;
                if (rec && d) { const delta = n - dayNum(d.start); if (delta) ctx.commit(rec.id, dateField.id, shiftDate(d, delta)); }
                setDrag(null); setOverDay(null);
              }}
              className={cn('group/day relative min-h-28 border-b border-r border-line/70 p-1.5 [&:nth-child(7n)]:border-r-0', !inMonth && 'bg-surface-2/40', overDay === n && 'bg-primary/5')}>
              <div className="flex items-center justify-between">
                <span className={cn('grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs tabular-nums', n === t ? 'bg-primary font-semibold text-primary-fg' : inMonth ? 'text-ink-2' : 'text-muted/70')}>{new Date(n * DAY).getUTCDate()}</span>
                {ctx.editable && <button type="button" onClick={() => ctx.create({ [dateField.id]: { start: dayStr(n) } })} aria-label={`New record on ${dayStr(n)}`} className="rounded p-0.5 text-muted opacity-0 hover:bg-surface-2 hover:text-ink focus:opacity-100 group-hover/day:opacity-100"><Plus className="h-3.5 w-3.5" /></button>}
              </div>
              <ul className="mt-1 space-y-1">
                {list.slice(0, max).map(({ r, d }) => {
                  const s = dayNum(d!.start); const multi = !!d!.end && dayNum(d!.end) > s;
                  return (
                    <li key={r.id}>
                      <button type="button" draggable={ctx.editable} onDragStart={(e) => { e.dataTransfer.setData('text/x-record', r.id); setDrag(r.id); }} onDragEnd={() => { setDrag(null); setOverDay(null); }}
                        onClick={() => ctx.open(r.id)} title={titleOf(r)}
                        className={cn('block w-full truncate rounded-md px-1.5 py-0.5 text-left text-xs font-medium transition hover:brightness-95', multi ? 'bg-accent/15 text-ink' : 'bg-primary/12 text-ink', drag === r.id && 'opacity-40')}>
                        {multi && n !== s ? '↳ ' : ''}{titleOf(r)}
                      </button>
                    </li>
                  );
                })}
                {list.length > 3 && <li><button type="button" onClick={() => setExpanded(expanded === n ? null : n)} className="px-1 text-[11px] text-muted hover:text-ink">{expanded === n ? 'Show less' : `+${list.length - 3} more`}</button></li>}
              </ul>
            </div>
          );
        })}
      </div>
      {undated > 0 && <p className="px-3 py-2 text-xs text-muted">{undated} record{undated === 1 ? '' : 's'} without “{dateField.name}” {undated === 1 ? 'is' : 'are'} not shown on the calendar.</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ gallery */
const IMG = /\.(png|jpe?g|gif|webp|avif)$/i;
function hue(s: string) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
export function GalleryView({ ctx, records }: { ctx: DbCtx; records: DbRecord[] }) {
  const cover = ctx.fields.find((f) => f.id === ctx.view.coverField);
  const others = ctx.shown.filter((f) => f.id !== TITLE_FIELD && f.id !== cover?.id);
  return (
    <div className={cn('grid gap-3', ctx.compact ? 'grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]')}>
      {records.map((r) => {
        const fileId = cover?.type === 'file' ? ((r.values[cover.id] as string[] | undefined) ?? []).find((id) => IMG.test(ctx.lk.files[id] ?? '')) : undefined;
        const sel = cover?.type === 'select' ? cover.options?.find((o) => o.id === r.values[cover.id]) : undefined;
        const h = hue(r.id);
        return (
          <button type="button" key={r.id} onClick={() => ctx.open(r.id)} className="group overflow-hidden rounded-2xl border border-line bg-surface text-left shadow-sm transition hover:border-line-strong hover:shadow-md">
            <div className="relative h-28 overflow-hidden" style={fileId ? undefined : { background: sel ? `linear-gradient(135deg, ${sel.color}55, ${sel.color}18)` : `linear-gradient(135deg, hsl(${h} 55% 78% / .55), hsl(${(h + 40) % 360} 60% 85% / .35))` }}>
              {fileId
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={`/api/files/${fileId}/download?inline=1`} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500" />
                : <span className="absolute bottom-2 left-3 font-display text-3xl font-semibold text-ink/25">{titleOf(r).slice(0, 1).toUpperCase()}</span>}
              {sel && <span className="absolute right-2 top-2"><Chip label={sel.label} color={sel.color} /></span>}
            </div>
            <div className="p-3">
              <div className="line-clamp-2 text-sm font-semibold text-ink">{titleOf(r)}</div>
              <div className="mt-2 flex flex-col gap-1.5 text-xs">
                {others.slice(0, 5).map((f) => { const v = valueOf(f, r, ctx.fields); if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null; return <div key={f.id} className="flex min-w-0 items-center gap-1.5 overflow-hidden"><span className="shrink-0 text-muted">{f.name}</span><span className="min-w-0 truncate"><ValueView f={f} r={r} fields={ctx.fields} lk={ctx.lk} compact inert /></span></div>; })}
              </div>
            </div>
          </button>
        );
      })}
      {ctx.editable && <button type="button" onClick={() => ctx.create()} className="grid min-h-40 place-items-center rounded-2xl border border-dashed border-line-strong text-sm text-muted transition hover:border-primary hover:text-primary"><span className="flex items-center gap-1.5"><Plus className="h-4 w-4" />New record</span></button>}
    </div>
  );
}

/* ------------------------------------------------------------------ list */
export function ListView({ ctx, records, groups }: { ctx: DbCtx; records: DbRecord[]; groups: Grouped | null }) {
  const others = ctx.shown.filter((f) => f.id !== TITLE_FIELD);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const gf = ctx.fields.find((f) => f.id === ctx.view.groupBy);
  const rows = (list: DbRecord[]) => (
    <ul className="divide-y divide-line/70">
      {list.map((r) => (
        <li key={r.id}>
          <button type="button" onClick={() => ctx.open(r.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-surface-2/60">
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{titleOf(r)}</span>
            <span className="hidden min-w-0 shrink items-center justify-end gap-3 overflow-hidden text-xs sm:flex">
              {others.map((f) => { const v = valueOf(f, r, ctx.fields); if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || v === false) return null; return <span key={f.id} className="flex max-w-[14rem] items-center gap-1 overflow-hidden" title={f.name}>{LABELLED.includes(f.type) && f.type !== 'date' && <span className="text-muted">{f.name}</span>}<ValueView f={f} r={r} fields={ctx.fields} lk={ctx.lk} compact inert /></span>; })}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="rounded-xl border border-line bg-surface">
      {groups ? groups.map((g) => (
        <div key={g.key || '_none'} className="border-b border-line last:border-b-0">
          <div className="px-2"><GroupHeader g={g} field={gf} open={!closed.has(g.key)} onToggle={() => setClosed((s) => { const n = new Set(s); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}
            onAdd={ctx.editable && gf && ['select', 'checkbox'].includes(gf.type) ? () => ctx.create(groupValue(gf, g.key)) : undefined} /></div>
          {!closed.has(g.key) && rows(g.records)}
        </div>
      )) : rows(records)}
      {ctx.editable && <button type="button" onClick={() => ctx.create({}, records.at(-1)?.id ?? null)} className="flex w-full items-center gap-1.5 border-t border-line/70 px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-ink"><Plus className="h-4 w-4" />New record</button>}
    </div>
  );
}

/* ------------------------------------------------------------------ timeline */
const ZOOM = { week: { px: 36, label: 'Weeks' }, month: { px: 12, label: 'Months' }, quarter: { px: 4, label: 'Quarters' } } as const;
type Zoom = keyof typeof ZOOM;
export function TimelineView({ ctx, records, dateField, groups }: { ctx: DbCtx; records: DbRecord[]; dateField: Field; groups: Grouped | null }) {
  const [zoom, setZoom] = useState<Zoom>('month');
  const [preview, setPreview] = useState<{ id: string; ds: number; de: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const px = ZOOM[zoom].px;
  const t = todayNum();
  const dated = records.filter((r) => (r.values[dateField.id] as DateValue | undefined)?.start);
  const span = useMemo(() => {
    let lo = t - 21, hi = t + 60;
    for (const r of dated) { const d = r.values[dateField.id] as DateValue; lo = Math.min(lo, dayNum(d.start) - 7); hi = Math.max(hi, dayNum(d.end ?? d.start) + 21); }
    if (zoom !== 'week') { lo = Math.round(Date.UTC(new Date(lo * DAY).getUTCFullYear(), new Date(lo * DAY).getUTCMonth(), 1) / DAY); }
    return { lo, hi: Math.min(hi, lo + 3 * 366) };
  }, [dated, dateField.id, t, zoom]);
  const width = (span.hi - span.lo + 1) * px;
  const ticks: { n: number; label: string; major: boolean }[] = [];
  for (let n = span.lo; n <= span.hi; n++) {
    const d = new Date(n * DAY);
    if (zoom === 'week' ? true : d.getUTCDate() === 1) ticks.push({ n, label: zoom === 'week' ? String(d.getUTCDate()) : d.toLocaleDateString('en-GB', { month: 'short', year: d.getUTCMonth() === 0 ? 'numeric' : undefined, timeZone: 'UTC' }), major: d.getUTCDate() === 1 });
  }
  const months = zoom === 'week' ? ticks.filter((x) => x.major || x.n === span.lo).map((x) => ({ n: x.n, label: new Date(x.n * DAY).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) })) : [];

  const startDrag = (r: DbRecord, mode: 'move' | 'end', e: React.PointerEvent) => {
    if (!ctx.editable) return;
    e.preventDefault(); e.stopPropagation();
    const d = r.values[dateField.id] as DateValue; const x0 = e.clientX; let moved = false;
    let cur = { ds: 0, de: 0 };
    const mv = (ev: PointerEvent) => {
      const delta = Math.round((ev.clientX - x0) / px); if (Math.abs(ev.clientX - x0) > 3) moved = true;
      const s0 = dayNum(d.start), e0 = dayNum(d.end ?? d.start);
      cur = mode === 'move' ? { ds: delta, de: delta } : { ds: 0, de: Math.max(s0 - e0, delta) };
      setPreview({ id: r.id, ...cur });
    };
    const up = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); setPreview(null);
      if (!moved) { ctx.open(r.id); return; }
      if (cur.ds || cur.de) {
        const base = mode === 'end' && !d.end ? { ...d, end: d.start } : d;
        ctx.commit(r.id, dateField.id, shiftDate(base, cur.ds, cur.de));
      }
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };

  const bar = (r: DbRecord) => {
    const d = r.values[dateField.id] as DateValue | undefined;
    if (!d?.start) return <div className="flex h-full items-center pl-3 text-xs text-muted">No date</div>;
    const p = preview?.id === r.id ? preview : { ds: 0, de: 0 };
    const s = dayNum(d.start) + p.ds, e = Math.max(s, dayNum(d.end ?? d.start) + p.de);
    const sel = ctx.fields.find((f) => f.type === 'select' && f.id === ctx.view.groupBy) ?? ctx.fields.find((f) => f.type === 'select');
    const color = sel?.options?.find((o) => o.id === r.values[sel.id])?.color ?? 'var(--primary)';
    const barW = Math.max(Math.max(px, 14), (e - s + 1) * px);
    return (
      <>
      <div role="button" tabIndex={0} onKeyDown={(ev) => { if (ev.key === 'Enter') ctx.open(r.id); }} onPointerDown={(ev) => startDrag(r, 'move', ev)}
        title={`${titleOf(r)} · ${d.start.slice(0, 10)}${d.end ? ` → ${d.end.slice(0, 10)}` : ''}`}
        className={cn('group/bar absolute top-1.5 flex h-6 items-center overflow-hidden rounded-md px-2 text-xs font-medium text-white shadow-sm transition-[filter] hover:brightness-105', ctx.editable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer', preview?.id === r.id && 'ring-2 ring-primary/40')}
        style={{ left: (s - span.lo) * px, width: barW, background: color }}>
        {barW >= 90 && <span className="truncate drop-shadow-sm">{titleOf(r)}</span>}
        {ctx.editable && dateField.withEnd && <span onPointerDown={(ev) => startDrag(r, 'end', ev)} aria-hidden className="absolute right-0 top-0 h-full w-2 cursor-ew-resize bg-white/0 hover:bg-white/30" />}
      </div>
      {barW < 90 && <span aria-hidden className="pointer-events-none absolute top-1.5 flex h-6 items-center whitespace-nowrap pl-2 text-xs text-ink-2" style={{ left: (s - span.lo) * px + barW }}>{titleOf(r)}</span>}
      </>
    );
  };

  const rowsOf = (list: DbRecord[]) => list.map((r) => (
    <div key={r.id} className="flex h-9 border-b border-line/50">
      <button type="button" onClick={() => ctx.open(r.id)} className="sticky left-0 z-[5] w-52 shrink-0 truncate border-r border-line bg-surface px-3 text-left text-sm text-ink hover:bg-surface-2">{titleOf(r)}</button>
      <div className="relative shrink-0" style={{ width }}>{bar(r)}</div>
    </div>
  ));

  return (
    <div className="rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <CalendarDays className="h-4 w-4 text-muted" /><span className="text-sm text-ink-2">By {dateField.name.toLowerCase()}</span>
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Zoom">
          {(Object.keys(ZOOM) as Zoom[]).map((z) => <button key={z} type="button" aria-pressed={zoom === z} onClick={() => setZoom(z)} className={cn(btn(zoom === z ? 'subtle' : 'ghost', 'xs'))}>{ZOOM[z].label}</button>)}
          <button type="button" className={btn('secondary', 'xs')} onClick={() => scroller.current?.scrollTo({ left: Math.max(0, (t - span.lo) * px - 240), behavior: 'smooth' })}>Today</button>
        </div>
      </div>
      <div ref={scroller} className="max-h-[70vh] overflow-auto" style={{ scrollbarGutter: 'stable' }}>
        <div style={{ width: width + 208 }} className="relative">
          <div className="sticky top-0 z-10 flex border-b border-line bg-surface-2/95 backdrop-blur">
            <div className="sticky left-0 z-[6] w-52 shrink-0 border-r border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-muted">Record</div>
            <div className="relative h-11 shrink-0" style={{ width }}>
              {months.map((m) => <span key={m.n} className="absolute top-1 whitespace-nowrap px-1 text-[11px] font-medium text-ink-2" style={{ left: (m.n - span.lo) * px }}>{m.label}</span>)}
              {ticks.map((x) => <span key={x.n} className={cn('absolute bottom-1 whitespace-nowrap border-l px-1 text-[10px] tabular-nums', x.major ? 'border-line-strong text-ink-2' : 'border-line text-muted')} style={{ left: (x.n - span.lo) * px }}>{x.label}</span>)}
            </div>
          </div>
          <div className="relative">
            <div aria-hidden className="pointer-events-none absolute bottom-0 top-0 z-[4] w-0.5 bg-accent/70" style={{ left: 208 + (t - span.lo) * px + px / 2 }} />
            {groups ? groups.map((g) => (
              <div key={g.key || '_none'}>
                <div className="sticky left-0 flex h-8 items-center gap-2 border-b border-line bg-surface-2/50 px-3 text-xs font-medium">{g.color ? <Chip label={g.label} color={g.color} /> : g.label}<span className="text-muted">{g.records.length}</span></div>
                {rowsOf(g.records)}
              </div>
            )) : rowsOf(records)}
            {ctx.editable && <button type="button" onClick={() => ctx.create({ [dateField.id]: { start: dayStr(t) } })} className="sticky left-0 flex h-9 w-52 items-center gap-1.5 px-3 text-sm text-muted hover:text-ink"><Plus className="h-4 w-4" />New record</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
