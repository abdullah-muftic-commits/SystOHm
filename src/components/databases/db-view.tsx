'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Table2, Columns3, CalendarDays, LayoutGrid, List as ListIcon, GanttChart, Plus, Search, Filter as FilterIcon, ArrowUpDown, Group, Eye, Settings2, X,
  MoreHorizontal, Pencil, Copy, Trash2, Download, ExternalLink, Info, Database, ArrowUp, ArrowDown,
} from 'lucide-react';
import { Menu, MenuItem, MenuLabel, MenuSeparator, Pop, useToast } from '@/components/ui-client';
import { btn, EmptyState } from '@/components/ui';
import {
  TITLE_FIELD, VIEW_TYPES, applyView, groupRecords, opsFor, rid,
  type DbRecord, type Field, type Filter, type Lookups, type View, type ViewType,
} from '@/lib/database-model';
import { createRecord, deleteRecords, moveRecord, saveSchema, updateRecordValue } from '@/app/(app)/databases/actions';
import { cn } from '@/lib/utils';
import { FIELD_ICONS } from './cells';
import type { DbCtx } from './ctx';
import { BoardView, CalendarView, GalleryView, ListView, TableView, TimelineView } from './views';
import { FieldsEditor } from './fields-editor';
import { RecordDrawer } from './record-drawer';

export const VIEW_ICONS: Record<ViewType, React.ComponentType<{ className?: string }>> = { table: Table2, kanban: Columns3, calendar: CalendarDays, gallery: LayoutGrid, list: ListIcon, timeline: GanttChart };

export type DatabaseViewProps = {
  id: string; title: string;
  initial: { fields: Field[]; views: View[]; version: number; records: DbRecord[]; lookups: Lookups; truncated: boolean; relationTargets: Record<string, { id: string; title: string }[]> };
  editable: boolean; canSchema: boolean; me: string; meName: string;
  groups: { id: string; code: string; color: string }[];
  databases?: { id: string; title: string }[];
  /** Embedded in a page: one view, no schema editing, view changes are not saved. */
  compact?: boolean; initialViewId?: string | null; initialRecordId?: string | null; limit?: number;
};

type Res = { ok: true; data?: unknown; message?: string } | { ok: false; error: string };

export function DatabaseView(props: DatabaseViewProps) {
  const { id, editable, canSchema, compact, me } = props;
  const toast = useToast();
  const router = useRouter();
  const [fields, setFields] = useState(props.initial.fields);
  const [views, setViews] = useState(props.initial.views);
  const [records, setRecords] = useState(props.initial.records);
  const [lk, setLk] = useState(props.initial.lookups);
  const [viewId, setViewId] = useState(() => (props.initialViewId && props.initial.views.some((v) => v.id === props.initialViewId) ? props.initialViewId : props.initial.views[0]?.id));
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(props.initialRecordId ?? null);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [focusField, setFocusField] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [localOnly, setLocalOnly] = useState(false);
  const [saving, setSaving] = useState(0);
  const versionRef = useRef(props.initial.version);
  const fieldsRef = useRef(fields); fieldsRef.current = fields;
  const viewsRef = useRef(views); viewsRef.current = views;
  const recordsRef = useRef(records); recordsRef.current = records;
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const viewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const persistViews = editable && !compact;

  // Server state changed (e.g. restored from history): adopt it.
  useEffect(() => {
    setFields(props.initial.fields); setViews(props.initial.views); setRecords(props.initial.records); setLk(props.initial.lookups); versionRef.current = props.initial.version;
  }, [props.initial]);

  /** Serialises writes so that, for example, a new select option is saved before a record uses it. */
  const enqueue = useCallback(<T extends Res>(fn: () => Promise<T>, onDone?: (r: T) => void) => {
    setSaving((n) => n + 1);
    queue.current = queue.current.then(fn).then((r) => { onDone?.(r); if (!r.ok) toast('error', r.error); return r; })
      .catch(() => { toast('error', 'Could not reach the server. Your last change may not be saved.'); })
      .finally(() => setSaving((n) => n - 1));
    return queue.current;
  }, [toast]);

  const saveSchemaNow = useCallback((input: { fields?: Field[]; views?: View[] }) => new Promise<boolean>((resolve) => {
    enqueue(() => saveSchema(id, input, versionRef.current) as Promise<Res>, (r) => {
      if (r.ok) {
        const d = r.data as { version: number; fields: Field[]; views: View[] };
        versionRef.current = d.version;
        if (input.fields) setFields(d.fields);
        if (input.fields && !viewTimer.current) setViews(d.views);
        if (input.fields) router.refresh(); // conversions may have changed record values
      }
      resolve(r.ok);
    });
  }), [enqueue, id, router]);

  const view = views.find((v) => v.id === viewId) ?? views[0];
  const updateView = useCallback((patch: Partial<View>) => {
    const next = viewsRef.current.map((v) => (v.id === viewId ? { ...v, ...patch } : v));
    setViews(next);
    if (!persistViews) { setLocalOnly(true); return; }
    if (viewTimer.current) clearTimeout(viewTimer.current);
    viewTimer.current = setTimeout(() => { viewTimer.current = null; saveSchemaNow({ views: viewsRef.current }); }, 700);
  }, [viewId, persistViews, saveSchemaNow]);
  const setAllViews = (next: View[], nextId?: string) => {
    setViews(next); if (nextId) setViewId(nextId);
    if (persistViews) saveSchemaNow({ views: next });
  };

  const commit = useCallback((recordId: string, fieldId: string, value: unknown, lookups?: Partial<Lookups>) => {
    const prev = recordsRef.current.find((r) => r.id === recordId)?.values[fieldId];
    const apply = (v: unknown) => setRecords((rs) => rs.map((r) => {
      if (r.id !== recordId) return r;
      const values = { ...r.values }; if (v === null || v === undefined) delete values[fieldId]; else values[fieldId] = v;
      return { ...r, values, updatedAt: new Date().toISOString(), updatedBy: props.meName };
    }));
    apply(value);
    if (lookups) setLk((l) => ({ people: { ...l.people, ...lookups.people }, files: { ...l.files, ...lookups.files }, groups: { ...l.groups, ...lookups.groups }, records: { ...l.records, ...lookups.records } }));
    if (fieldId === TITLE_FIELD) setLk((l) => ({ ...l, records: { ...l.records, [recordId]: String(value ?? 'Untitled') } }));
    enqueue(() => updateRecordValue(recordId, fieldId, value) as Promise<Res>, (r) => { if (r.ok) apply((r.data as { value: unknown }).value); else apply(prev); });
  }, [enqueue, props.meName]);

  const create = useCallback((values: Record<string, unknown> = {}, after: string | null = null) => {
    enqueue(() => createRecord(id, values, after) as Promise<Res>, (r) => {
      if (!r.ok) return;
      const d = r.data as { id: string; position: number; values: Record<string, unknown> };
      const now = new Date().toISOString();
      setRecords((rs) => [...rs, { id: d.id, values: d.values, position: d.position, createdAt: now, updatedAt: now, createdBy: props.meName, updatedBy: props.meName }]);
      setLk((l) => ({ ...l, records: { ...l.records, [d.id]: 'Untitled' } }));
      setFresh((s) => new Set(s).add(d.id));
      setOpenId(d.id);
    });
  }, [enqueue, id, props.meName]);

  const move = useCallback((recordId: string, beforeId: string | null, afterId: string | null) => {
    const pos = (x: string | null) => (x ? recordsRef.current.find((r) => r.id === x)?.position ?? null : null);
    const a = pos(afterId), b = pos(beforeId);
    const p = a !== null && b !== null ? (a + b) / 2 : a !== null ? a + 1 : b !== null ? b - 1 : 0;
    setRecords((rs) => rs.map((r) => (r.id === recordId ? { ...r, position: p } : r)));
    enqueue(() => moveRecord(recordId, beforeId, afterId) as Promise<Res>);
  }, [enqueue]);

  const remove = useCallback((ids: string[]) => {
    const n = ids.length;
    if (!window.confirm(n === 1 ? 'Delete this record? Its values are kept in the audit trail.' : `Delete ${n} records? Their values are kept in the audit trail.`)) return;
    const gone = recordsRef.current.filter((r) => ids.includes(r.id));
    setRecords((rs) => rs.filter((r) => !ids.includes(r.id)));
    setSelected(new Set()); if (openId && ids.includes(openId)) setOpenId(null);
    enqueue(() => deleteRecords(id, ids) as Promise<Res>, (r) => { if (r.ok) toast('success', n === 1 ? 'Record deleted' : `${n} records deleted`); else setRecords((rs) => [...rs, ...gone]); });
  }, [enqueue, id, openId, toast]);

  const addOption = useCallback((fieldId: string, label: string) => {
    if (!canSchema) return null;
    const oid = rid();
    const next = fieldsRef.current.map((f) => (f.id === fieldId ? { ...f, options: [...(f.options ?? []), { id: oid, label: label.trim().slice(0, 100), color: ['#C8643B', '#B98A23', '#5E8C4A', '#3F6E8C', '#7A5C99', '#B4536B', '#8A7A66', '#2F8F86'][(f.options?.length ?? 0) % 8] }] } : f));
    setFields(next);
    saveSchemaNow({ fields: next });
    return oid;
  }, [canSchema, saveSchemaNow]);

  const shown = useMemo(() => {
    if (!view) return fields;
    const vis = view.visible;
    return vis ? fields.filter((f) => f.id === TITLE_FIELD || vis.includes(f.id)) : fields;
  }, [fields, view]);

  const visibleRecords = useMemo(() => {
    if (!view) return [];
    let rs = applyView(records, view, fields, lk, { search, me });
    // Records created a moment ago stay visible even if they do not (yet) match the filters.
    const missing = records.filter((r) => fresh.has(r.id) && !rs.includes(r));
    if (missing.length) rs = [...rs, ...missing];
    return props.limit ? rs.slice(0, props.limit) : rs;
  }, [records, view, fields, lk, search, me, fresh, props.limit]);

  const groupField = fields.find((f) => f.id === view?.groupBy);
  const groups = useMemo(() => (view && groupField && view.type !== 'calendar' && view.type !== 'gallery' ? groupRecords(visibleRecords, groupField, fields, lk) : null), [view, groupField, visibleRecords, fields, lk]);
  const dateField = fields.find((f) => f.id === view?.dateField && f.type === 'date') ?? fields.find((f) => f.type === 'date');

  const relationOptions = useCallback((f: Field) => props.initial.relationTargets[f.relationDb ?? id] ?? (f.relationDb ? [] : records.map((r) => ({ id: r.id, title: String(r.values[TITLE_FIELD] ?? 'Untitled') }))), [props.initial.relationTargets, id, records]);

  const ctx: DbCtx = {
    dbId: id, fields, lk, editable, canSchema: canSchema && !compact, groups: props.groups, relationOptions, view: view!, shown, compact, me,
    commit, open: setOpenId, create, move, addOption, updateView, selected, setSelected,
    editField: canSchema && !compact ? (fid) => { setFocusField(fid); setFieldsOpen(true); } : undefined,
  };

  const openIdx = visibleRecords.findIndex((r) => r.id === openId);
  const openRecord = records.find((r) => r.id === openId) ?? null;

  if (!view) return <EmptyState icon={<Database />} title="This database has no views" />;

  const kanbanField = view.type === 'kanban' ? groupField ?? fields.find((f) => f.type === 'select') : undefined;
  const body = (() => {
    if (records.length === 0) {
      return (
        <EmptyState icon={<Database />} title="No records yet" className="rounded-xl border border-dashed border-line-strong py-10"
          action={editable ? <button type="button" className={btn('primary', 'sm')} onClick={() => create()}><Plus className="h-4 w-4" />Add the first record</button> : undefined}>
          {editable ? 'Records are the rows of this database. Each one has the fields defined for it.' : 'Nothing has been added here yet.'}
        </EmptyState>
      );
    }
    if (visibleRecords.length === 0 && view.type !== 'calendar' && view.type !== 'timeline') {
      return (
        <EmptyState icon={<FilterIcon />} title="No records match" className="rounded-xl border border-dashed border-line-strong py-10"
          action={<button type="button" className={btn('secondary', 'sm')} onClick={() => { setSearch(''); updateView({ filters: [] }); }}>Clear search and filters</button>}>
          {records.length} record{records.length === 1 ? ' is' : 's are'} hidden by the current search or filters.
        </EmptyState>
      );
    }
    switch (view.type) {
      case 'table': return <TableView ctx={ctx} records={visibleRecords} groups={groups} />;
      case 'list': return <ListView ctx={ctx} records={visibleRecords} groups={groups} />;
      case 'gallery': return <GalleryView ctx={ctx} records={visibleRecords} />;
      case 'kanban':
        if (!kanbanField) return <NeedsField what="a field to group the board by (for example a single-select status)" canSchema={ctx.canSchema} onFields={() => setFieldsOpen(true)} />;
        return <BoardView ctx={{ ...ctx, view: { ...view, groupBy: kanbanField.id } }} groups={groupRecords(visibleRecords, kanbanField, fields, lk)} />;
      case 'calendar':
        if (!dateField) return <NeedsField what="a date field" canSchema={ctx.canSchema} onFields={() => setFieldsOpen(true)} />;
        return <CalendarView ctx={ctx} records={visibleRecords} dateField={dateField} />;
      case 'timeline':
        if (!dateField) return <NeedsField what="a date field" canSchema={ctx.canSchema} onFields={() => setFieldsOpen(true)} />;
        return <TimelineView ctx={ctx} records={visibleRecords} dateField={dateField} groups={groups} />;
    }
  })();

  return (
    <div className={cn('min-w-0', !compact && 'animate-rise')}>
      {/* View tabs */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-line pb-2">
        <div role="group" aria-label="Views" className="-mb-px flex min-w-0 flex-wrap items-center gap-1">
          {(compact ? [view] : views).map((v) => {
            const Icon = VIEW_ICONS[v.type]; const active = v.id === view.id;
            return (
              <div key={v.id} className="flex items-center">
                <button type="button" aria-current={active ? 'true' : undefined} onClick={() => { setViewId(v.id); setSelected(new Set()); }}
                  className={cn('flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm transition', active ? 'bg-surface-2 font-medium text-ink shadow-[inset_0_-2px_0_var(--primary)]' : 'text-muted hover:bg-surface-2 hover:text-ink')}>
                  <Icon className="h-4 w-4" />{v.name}
                </button>
                {active && persistViews && <ViewMenu view={v} count={views.length}
                  onRename={(name) => setAllViews(views.map((x) => (x.id === v.id ? { ...x, name } : x)))}
                  onDuplicate={() => { const copy = { ...structuredClone(v), id: rid(), name: `${v.name} (copy)` }; setAllViews([...views, copy], copy.id); }}
                  onDelete={() => { if (!window.confirm(`Delete the view “${v.name}”? Records are not affected.`)) return; const next = views.filter((x) => x.id !== v.id); setAllViews(next, next[0].id); }} />}
              </div>
            );
          })}
          {persistViews && (
            <Menu align="start" trigger={<button type="button" className={btn('ghost', 'sm', 'text-muted')} aria-label="Add a view"><Plus className="h-4 w-4" /><span className="hidden sm:inline">View</span></button>}>
              <MenuLabel>New view</MenuLabel>
              {(Object.keys(VIEW_TYPES) as ViewType[]).map((t) => { const Icon = VIEW_ICONS[t]; return (
                <MenuItem key={t} icon={<Icon />} onSelect={() => {
                  const nv: View = { id: rid(), name: VIEW_TYPES[t].label, type: t, filters: [], sorts: [], groupBy: t === 'kanban' ? fields.find((f) => f.type === 'select')?.id ?? null : null, dateField: ['calendar', 'timeline'].includes(t) ? fields.find((f) => f.type === 'date')?.id ?? null : null };
                  setAllViews([...views, nv], nv.id);
                }}>{VIEW_TYPES[t].label}</MenuItem>); })}
            </Menu>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {saving > 0 && <span className="mr-1 text-xs text-muted" aria-live="polite">Saving…</span>}
          <label className="relative">
            <span className="sr-only">Search this database</span>
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className="h-8 w-32 rounded-lg border border-transparent bg-transparent pl-7 pr-2 text-sm outline-none transition-all hover:bg-surface-2 focus:w-48 focus:border-line focus:bg-surface" />
          </label>
          <FilterPop view={view} fields={fields} lk={lk} groups={props.groups} onChange={updateView} />
          <SortPop view={view} fields={fields} onChange={updateView} />
          {view.type !== 'calendar' && view.type !== 'gallery' && <GroupPop view={view} fields={fields} onChange={updateView} />}
          <PropsPop view={view} fields={fields} onChange={updateView} />
          {!compact && <LayoutPop view={view} fields={fields} onChange={updateView} />}
          {!compact && (
            <Menu trigger={<button type="button" className={btn('ghost', 'icon-sm')} aria-label="More database actions"><MoreHorizontal className="h-4 w-4" /></button>}>
              {ctx.canSchema && <MenuItem icon={<Settings2 />} onSelect={() => { setFocusField(null); setFieldsOpen(true); }}>Edit fields…</MenuItem>}
              <MenuItem icon={<Download />} onSelect={() => { window.location.href = `/api/databases/${id}/export?view=${view.id}${search ? `&q=${encodeURIComponent(search)}` : ''}`; }}>Export this view as CSV</MenuItem>
            </Menu>
          )}
          {compact && <Link href={`/databases/${id}?view=${view.id}`} className={btn('ghost', 'icon-sm')} aria-label="Open the full database" title="Open the full database"><ExternalLink className="h-4 w-4" /></Link>}
          {editable && <button type="button" className={btn('primary', 'sm', 'ml-1')} onClick={() => create()}><Plus className="h-4 w-4" />New</button>}
        </div>
      </div>

      {(view.filters.length > 0 || view.sorts.length > 0 || localOnly) && (
        <div className="flex flex-wrap items-center gap-1.5 py-2 text-xs">
          {view.sorts.map((s) => { const f = fields.find((x) => x.id === s.fieldId); return f && <span key={s.fieldId} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-ink-2">{s.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}{f.name}<button type="button" aria-label={`Remove sort by ${f.name}`} onClick={() => updateView({ sorts: view.sorts.filter((x) => x !== s) })}><X className="h-3 w-3" /></button></span>; })}
          {view.filters.map((flt, i) => { const f = fields.find((x) => x.id === flt.fieldId); if (!f) return null; const op = opsFor(f.type).find((o) => o.op === flt.op); return <span key={i} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-ink"><FilterIcon className="h-3 w-3" />{f.name} {op?.label} {op?.needsValue && <b className="font-medium">{filterLabel(f, flt, lk, props.groups)}</b>}<button type="button" aria-label="Remove filter" onClick={() => updateView({ filters: view.filters.filter((_, j) => j !== i) })}><X className="h-3 w-3" /></button></span>; })}
          {localOnly && <span className="inline-flex items-center gap-1 text-muted"><Info className="h-3 w-3" />{compact ? 'Changes here are temporary.' : 'Only you see these changes; they are not saved.'}</span>}
        </div>
      )}

      {selected.size > 0 && editable && (
        <div className="my-2 flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-1.5 text-sm animate-pop">
          <span className="font-medium">{selected.size} selected</span>
          <button type="button" className={btn('danger-ghost', 'xs', 'ml-auto')} onClick={() => remove([...selected])}><Trash2 className="h-3.5 w-3.5" />Delete</button>
          <button type="button" className={btn('ghost', 'xs')} onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      <div className="mt-3">{body}</div>
      <div className="mt-2 flex items-center gap-2 text-xs text-muted">
        <span>{visibleRecords.length === records.length ? `${records.length} record${records.length === 1 ? '' : 's'}` : `${visibleRecords.length} of ${records.length} records`}</span>
        {props.initial.truncated && <span>· showing the first {records.length.toLocaleString('en-GB')} records</span>}
      </div>

      <RecordDrawer ctx={ctx} record={openRecord} index={openIdx} count={visibleRecords.length} onClose={() => setOpenId(null)} onDelete={(rid) => remove([rid])}
        onStep={(d) => { const next = visibleRecords[openIdx + d]; if (next) setOpenId(next.id); }} />
      {ctx.canSchema && <FieldsEditor open={fieldsOpen} onOpenChange={setFieldsOpen} fields={fields} focusId={focusField} databases={props.databases ?? []} dbId={id} onSave={(f) => saveSchemaNow({ fields: f })} />}
    </div>
  );
}

function NeedsField({ what, canSchema, onFields }: { what: string; canSchema: boolean; onFields: () => void }) {
  return (
    <EmptyState icon={<Info />} title="This layout needs another field" className="rounded-xl border border-dashed border-line-strong py-10"
      action={canSchema ? <button type="button" className={btn('secondary', 'sm')} onClick={onFields}><Settings2 className="h-4 w-4" />Edit fields</button> : undefined}>
      Add {what} to use this view{canSchema ? '' : ' — ask someone who manages this database'}.
    </EmptyState>
  );
}

function filterLabel(f: Field, flt: Filter, lk: Lookups, groups: { id: string; code: string }[]) {
  const v = flt.value;
  if (v === null || v === undefined || v === '') return '…';
  if (v === 'me') return 'me';
  if (v === 'today') return 'today';
  if (f.type === 'select' || f.type === 'multi_select') return f.options?.find((o) => o.id === v)?.label ?? '?';
  if (f.type === 'member') return lk.people[String(v)] ?? '?';
  if (f.type === 'group') return groups.find((g) => g.id === v)?.code ?? '?';
  if (f.type === 'relation') return lk.records[String(v)] ?? '?';
  if (f.type === 'file') return lk.files[String(v)] ?? '?';
  return String(v);
}

/* ------------------------------------------------------------------ toolbar popovers */
const popBtn = (active: boolean) => cn(btn('ghost', 'sm'), active && 'text-primary');

function ViewMenu({ view, count, onRename, onDuplicate, onDelete }: { view: View; count: number; onRename: (n: string) => void; onDuplicate: () => void; onDelete: () => void }) {
  const [name, setName] = useState(view.name);
  useEffect(() => setName(view.name), [view.name]);
  return (
    <Pop className="w-64" trigger={<button type="button" className="ml-0.5 rounded-md p-1 text-muted hover:bg-surface-2 hover:text-ink" aria-label={`Options for view ${view.name}`}><MoreHorizontal className="h-3.5 w-3.5" /></button>}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim() && name !== view.name) onRename(name.trim()); }} className="flex items-center gap-1.5">
        <Pencil className="h-3.5 w-3.5 text-muted" />
        <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => { if (name.trim() && name !== view.name) onRename(name.trim()); }} maxLength={80} aria-label="View name" className="h-8 flex-1 rounded-md border border-line bg-surface px-2 text-sm outline-none focus:border-primary" />
      </form>
      <div className="mt-2 flex flex-col">
        <button type="button" onClick={onDuplicate} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2"><Copy className="h-4 w-4" />Duplicate view</button>
        <button type="button" onClick={onDelete} disabled={count <= 1} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-danger hover:bg-danger-soft disabled:opacity-40"><Trash2 className="h-4 w-4" />Delete view</button>
      </div>
    </Pop>
  );
}

const selCls = 'h-8 rounded-md border border-line bg-surface px-1.5 text-sm outline-none focus:border-primary';

function FilterValue({ f, flt, lk, groups, onChange }: { f: Field; flt: Filter; lk: Lookups; groups: { id: string; code: string }[]; onChange: (v: string | number | null) => void }) {
  const v = flt.value ?? '';
  if (f.type === 'select' || f.type === 'multi_select') return <select className={selCls} value={String(v)} onChange={(e) => onChange(e.target.value || null)} aria-label="Value"><option value="">Choose…</option>{f.options?.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>;
  if (f.type === 'member') return <select className={selCls} value={String(v)} onChange={(e) => onChange(e.target.value || null)} aria-label="Value"><option value="">Choose…</option><option value="me">Me (whoever is viewing)</option>{Object.entries(lk.people).sort((a, b) => a[1].localeCompare(b[1])).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>;
  if (f.type === 'group') return <select className={selCls} value={String(v)} onChange={(e) => onChange(e.target.value || null)} aria-label="Value"><option value="">Choose…</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}</select>;
  if (f.type === 'relation' || f.type === 'file') { const src = f.type === 'file' ? lk.files : lk.records; return <select className={selCls} value={String(v)} onChange={(e) => onChange(e.target.value || null)} aria-label="Value"><option value="">Choose…</option>{Object.entries(src).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>; }
  if (f.type === 'date') return (
    <span className="flex items-center gap-1">
      <input type="date" className={selCls} value={v === 'today' ? '' : String(v)} disabled={v === 'today'} onChange={(e) => onChange(e.target.value || null)} aria-label="Date" />
      <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={v === 'today'} onChange={(e) => onChange(e.target.checked ? 'today' : null)} className="accent-[var(--primary)]" />Today</label>
    </span>
  );
  if (f.type === 'number') return <input type="number" step="any" className={cn(selCls, 'w-24')} value={String(v)} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} aria-label="Number" />;
  return <input className={cn(selCls, 'w-32')} value={String(v)} onChange={(e) => onChange(e.target.value || null)} placeholder="Value" aria-label="Value" />;
}

function FilterPop({ view, fields, lk, groups, onChange }: { view: View; fields: Field[]; lk: Lookups; groups: { id: string; code: string }[]; onChange: (p: Partial<View>) => void }) {
  const set = (i: number, patch: Partial<Filter>) => onChange({ filters: view.filters.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  return (
    <Pop align="end" className="w-[34rem] max-w-[calc(100vw-2rem)]" trigger={<button type="button" className={popBtn(view.filters.length > 0)}><FilterIcon className="h-4 w-4" /><span className="hidden md:inline">Filter</span>{view.filters.length > 0 && <span className="tabular-nums">{view.filters.length}</span>}</button>}>
      <div className="mb-2 text-sm font-medium">Filters</div>
      {view.filters.length === 0 && <p className="mb-2 text-xs text-muted">Show only the records that match conditions you choose.</p>}
      <ul className="space-y-1.5">
        {view.filters.map((flt, i) => {
          const f = fields.find((x) => x.id === flt.fieldId)!; const ops = opsFor(f.type); const op = ops.find((o) => o.op === flt.op);
          return (
            <li key={i} className="flex flex-wrap items-center gap-1.5">
              <span className="w-12 text-right text-xs text-muted">{i === 0 ? 'Where' : (
                <select className="rounded bg-transparent text-xs" value={view.filterMode ?? 'and'} onChange={(e) => onChange({ filterMode: e.target.value as 'and' | 'or' })} disabled={i > 1} aria-label="Combine filters with"><option value="and">and</option><option value="or">or</option></select>)}</span>
              <select className={selCls} value={flt.fieldId} aria-label="Field" onChange={(e) => { const nf = fields.find((x) => x.id === e.target.value)!; set(i, { fieldId: nf.id, op: opsFor(nf.type)[0].op, value: null }); }}>{fields.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
              <select className={selCls} value={flt.op} aria-label="Condition" onChange={(e) => set(i, { op: e.target.value as Filter['op'] })}>{ops.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}</select>
              {op?.needsValue && <FilterValue f={f} flt={flt} lk={lk} groups={groups} onChange={(v) => set(i, { value: v })} />}
              <button type="button" className={btn('ghost', 'icon-sm', 'ml-auto')} aria-label="Remove filter" onClick={() => onChange({ filters: view.filters.filter((_, j) => j !== i) })}><X className="h-3.5 w-3.5" /></button>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" className={btn('ghost', 'sm')} onClick={() => { const f = fields[0]; onChange({ filters: [...view.filters, { fieldId: f.id, op: opsFor(f.type)[0].op, value: null }] }); }}><Plus className="h-4 w-4" />Add a filter</button>
        {view.filters.length > 0 && <button type="button" className={btn('ghost', 'sm', 'ml-auto text-muted')} onClick={() => onChange({ filters: [] })}>Clear all</button>}
      </div>
    </Pop>
  );
}

function SortPop({ view, fields, onChange }: { view: View; fields: Field[]; onChange: (p: Partial<View>) => void }) {
  return (
    <Pop align="end" className="w-80" trigger={<button type="button" className={popBtn(view.sorts.length > 0)}><ArrowUpDown className="h-4 w-4" /><span className="hidden md:inline">Sort</span></button>}>
      <div className="mb-2 text-sm font-medium">Sort</div>
      {view.sorts.length === 0 && <p className="mb-2 text-xs text-muted">Without a sort, records keep the order you arrange them in.</p>}
      <ul className="space-y-1.5">
        {view.sorts.map((s, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <select className={cn(selCls, 'flex-1')} value={s.fieldId} aria-label="Sort by" onChange={(e) => onChange({ sorts: view.sorts.map((x, j) => (j === i ? { ...x, fieldId: e.target.value } : x)) })}>{fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
            <select className={selCls} value={s.dir} aria-label="Direction" onChange={(e) => onChange({ sorts: view.sorts.map((x, j) => (j === i ? { ...x, dir: e.target.value as 'asc' | 'desc' } : x)) })}><option value="asc">Ascending</option><option value="desc">Descending</option></select>
            <button type="button" className={btn('ghost', 'icon-sm')} aria-label="Remove sort" onClick={() => onChange({ sorts: view.sorts.filter((_, j) => j !== i) })}><X className="h-3.5 w-3.5" /></button>
          </li>
        ))}
      </ul>
      {view.sorts.length < 5 && <button type="button" className={btn('ghost', 'sm', 'mt-2')} onClick={() => onChange({ sorts: [...view.sorts, { fieldId: fields.find((f) => !view.sorts.some((s) => s.fieldId === f.id))?.id ?? fields[0].id, dir: 'asc' }] })}><Plus className="h-4 w-4" />Add a sort</button>}
    </Pop>
  );
}

function GroupPop({ view, fields, onChange }: { view: View; fields: Field[]; onChange: (p: Partial<View>) => void }) {
  const options = fields.filter((f) => !['rich_text', 'formula', 'file', 'relation'].includes(f.type) && f.id !== TITLE_FIELD);
  return (
    <Pop align="end" className="w-72" trigger={<button type="button" className={popBtn(!!view.groupBy)}><Group className="h-4 w-4" /><span className="hidden md:inline">Group</span></button>}>
      <label className="text-sm font-medium" htmlFor="grp-sel">{view.type === 'kanban' ? 'Columns come from' : 'Group by'}</label>
      <select id="grp-sel" className={cn(selCls, 'mt-2 w-full')} value={view.groupBy ?? ''} onChange={(e) => onChange({ groupBy: e.target.value || null })}>
        {view.type !== 'kanban' && <option value="">No grouping</option>}
        {view.type === 'kanban' && !view.groupBy && <option value="">Choose a field…</option>}
        {options.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
      {view.type === 'kanban' && <p className="mt-2 text-xs text-muted">Cards can be dragged between columns when grouping by a single-select or checkbox field.</p>}
    </Pop>
  );
}

function PropsPop({ view, fields, onChange }: { view: View; fields: Field[]; onChange: (p: Partial<View>) => void }) {
  const vis = view.visible ?? fields.map((f) => f.id);
  const hidden = fields.length - fields.filter((f) => f.id === TITLE_FIELD || vis.includes(f.id)).length;
  return (
    <Pop align="end" className="w-72" trigger={<button type="button" className={popBtn(hidden > 0)}><Eye className="h-4 w-4" /><span className="hidden md:inline">Fields</span>{hidden > 0 && <span className="text-xs">({hidden} hidden)</span>}</button>}>
      <div className="mb-2 flex items-center justify-between text-sm font-medium">Shown in this view
        <span className="flex gap-1">
          <button type="button" className="text-xs font-normal text-primary hover:underline" onClick={() => onChange({ visible: null })}>Show all</button>
          <button type="button" className="text-xs font-normal text-muted hover:underline" onClick={() => onChange({ visible: [TITLE_FIELD] })}>Hide all</button>
        </span>
      </div>
      <ul className="max-h-72 space-y-0.5 overflow-y-auto">
        {fields.map((f) => { const Icon = FIELD_ICONS[f.type]; const on = f.id === TITLE_FIELD || vis.includes(f.id); return (
          <li key={f.id}><label className={cn('flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2', f.id === TITLE_FIELD && 'opacity-60')}>
            <input type="checkbox" checked={on} disabled={f.id === TITLE_FIELD} onChange={() => onChange({ visible: on ? vis.filter((x) => x !== f.id) : [...vis, f.id] })} className="accent-[var(--primary)]" />
            <Icon className="h-3.5 w-3.5 text-muted" /><span className="truncate">{f.name}</span>
          </label></li>); })}
      </ul>
    </Pop>
  );
}

function LayoutPop({ view, fields, onChange }: { view: View; fields: Field[]; onChange: (p: Partial<View>) => void }) {
  const dates = fields.filter((f) => f.type === 'date');
  const covers = fields.filter((f) => f.type === 'file' || f.type === 'select');
  return (
    <Pop align="end" className="w-80" trigger={<button type="button" className={btn('ghost', 'icon-sm')} aria-label="Layout options" title="Layout"><Settings2 className="h-4 w-4" /></button>}>
      <div className="text-sm font-medium">Layout</div>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {(Object.keys(VIEW_TYPES) as ViewType[]).map((t) => { const Icon = VIEW_ICONS[t]; return (
          <button key={t} type="button" aria-pressed={view.type === t} onClick={() => onChange({ type: t, ...(t === 'kanban' && !view.groupBy ? { groupBy: fields.find((f) => f.type === 'select')?.id ?? null } : {}), ...(['calendar', 'timeline'].includes(t) && !view.dateField ? { dateField: dates[0]?.id ?? null } : {}) })}
            className={cn('flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-xs transition', view.type === t ? 'border-primary bg-primary/10 text-ink' : 'border-line text-muted hover:border-line-strong hover:text-ink')}>
            <Icon className="h-4 w-4" />{VIEW_TYPES[t].label}
          </button>); })}
      </div>
      {(view.type === 'calendar' || view.type === 'timeline') && (
        <label className="mt-3 block text-sm">Date field
          <select className={cn(selCls, 'mt-1 w-full')} value={view.dateField ?? dates[0]?.id ?? ''} onChange={(e) => onChange({ dateField: e.target.value || null })}>
            {dates.length === 0 && <option value="">No date fields</option>}{dates.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
      )}
      {view.type === 'gallery' && (
        <label className="mt-3 block text-sm">Card cover
          <select className={cn(selCls, 'mt-1 w-full')} value={view.coverField ?? ''} onChange={(e) => onChange({ coverField: e.target.value || null })}>
            <option value="">Coloured pattern</option>{covers.map((f) => <option key={f.id} value={f.id}>{f.type === 'file' ? `Image from “${f.name}”` : `Colour of “${f.name}”`}</option>)}
          </select>
        </label>
      )}
    </Pop>
  );
}
