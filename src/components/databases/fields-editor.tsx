'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2, Lock, Info } from 'lucide-react';
import { Dialog, Menu, MenuItem, MenuLabel } from '@/components/ui-client';
import { btn, Input, Select, Textarea, Field as FormField, Notice } from '@/components/ui';
import { FIELD_TYPES, OPTION_COLORS, TITLE_FIELD, checkFormula, rid, type Field, type FieldType } from '@/lib/database-model';
import { cn } from '@/lib/utils';
import { Chip, FIELD_ICONS } from './cells';

const FUNCTIONS: [string, string][] = [
  ['if(cond, a, b)', 'a when cond is true, otherwise b'], ['and(a, b) · or(a, b) · not(a)', 'logic'], ['round(x, digits) · floor · ceil · abs', 'rounding'],
  ['min(a, b, …) · max · sum', 'numbers'], ['concat(a, b, …) · lower · upper · length', 'text'], ['contains(text, part) · empty(x)', 'tests'],
  ['today() · now() · year(d) · month(d)', 'dates'], ['daysBetween(a, b) · dateAdd(d, days)', 'date arithmetic'], ['start(range) · end(range) · format(d)', 'date ranges'],
];

/** Dialog for adding, renaming, re-typing, reordering and removing fields (requires manage rights; checked again on the server). */
export function FieldsEditor({ open, onOpenChange, fields, focusId, databases, dbId, onSave }: {
  open: boolean; onOpenChange: (o: boolean) => void; fields: Field[]; focusId?: string | null; databases: { id: string; title: string }[]; dbId: string;
  onSave: (fields: Field[]) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Field[]>(fields);
  const [sel, setSel] = useState<string>(focusId ?? fields[0]?.id);
  const [saving, setSaving] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  useEffect(() => { if (open) { setDraft(fields); setSel(focusId ?? fields[0]?.id); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(draft) !== JSON.stringify(fields);
  const f = draft.find((x) => x.id === sel);
  const set = (patch: Partial<Field>) => setDraft((d) => d.map((x) => (x.id === sel ? { ...x, ...patch } : x)));
  const original = fields.find((x) => x.id === sel);
  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    for (const x of draft) {
      if (!x.name.trim()) e[x.id] = 'Needs a name';
      else if (draft.some((y) => y !== x && y.name.trim().toLowerCase() === x.name.trim().toLowerCase())) e[x.id] = 'Two fields have this name';
      else if (x.type === 'formula') { const m = checkFormula(x.formula ?? '', draft.filter((y) => y.id !== x.id)); if (m) e[x.id] = m; }
    }
    return e;
  }, [draft]);

  const add = (type: FieldType) => {
    const id = rid();
    const base: Field = { id, name: `${FIELD_TYPES[type].label}${draft.some((x) => x.name === FIELD_TYPES[type].label) ? ` ${draft.length}` : ''}`, type };
    if (type === 'select' || type === 'multi_select') base.options = [];
    if (type === 'number') base.numberFormat = 'plain';
    if (type === 'formula') base.formula = '';
    if (type === 'relation') base.relationDb = null;
    setDraft((d) => [...d, base]); setSel(id);
  };
  const moveBy = (id: string, delta: number) => setDraft((d) => {
    const i = d.findIndex((x) => x.id === id); const j = i + delta;
    if (i <= 0 || j <= 0 || j >= d.length) return d;
    const n = [...d]; [n[i], n[j]] = [n[j], n[i]]; return n;
  });
  const insertRef = useRef<HTMLTextAreaElement>(null);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && dirty && !window.confirm('Discard your unsaved changes to the fields?')) return; onOpenChange(o); }} wide
      title="Fields" description="Fields define what every record in this database holds. Changes are recorded in the database history and can be restored.">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[14rem_minmax(0,1fr)]">
        <div>
          <ul className="space-y-0.5" aria-label="Fields">
            {draft.map((x, i) => {
              const Icon = FIELD_ICONS[x.type];
              return (
                <li key={x.id} draggable={x.id !== TITLE_FIELD} onDragStart={() => setDragId(x.id)} onDragEnd={() => setDragId(null)}
                  onDragOver={(e) => { if (dragId && x.id !== TITLE_FIELD) e.preventDefault(); }}
                  onDrop={() => { if (!dragId || dragId === x.id) return; setDraft((d) => { const n = d.filter((y) => y.id !== dragId); const at = n.findIndex((y) => y.id === x.id); n.splice(at + (d.findIndex((y) => y.id === dragId) < i ? 1 : 0), 0, d.find((y) => y.id === dragId)!); return n; }); }}
                  className={cn('group flex items-center gap-1 rounded-lg', dragId === x.id && 'opacity-40')}>
                  {x.id === TITLE_FIELD ? <Lock className="h-3 w-3 shrink-0 text-muted" aria-label="Title field" /> : <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-muted opacity-0 group-hover:opacity-100" aria-hidden />}
                  <button type="button" onClick={() => setSel(x.id)} aria-current={sel === x.id}
                    className={cn('flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm', sel === x.id ? 'bg-primary/10 text-ink' : 'text-ink-2 hover:bg-surface-2')}>
                    <Icon className="h-3.5 w-3.5 shrink-0 text-muted" /><span className="truncate">{x.name || 'Untitled'}</span>
                    {errors[x.id] && <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-danger" title={errors[x.id]} />}
                  </button>
                </li>
              );
            })}
          </ul>
          <Menu align="start" trigger={<button type="button" className={btn('ghost', 'sm', 'mt-2 w-full justify-start')}><Plus className="h-4 w-4" />Add a field</button>}>
            <MenuLabel>Field type</MenuLabel>
            {(Object.keys(FIELD_TYPES) as FieldType[]).map((t) => { const Icon = FIELD_ICONS[t]; return <MenuItem key={t} icon={<Icon />} onSelect={() => add(t)}><span className="flex flex-col"><span>{FIELD_TYPES[t].label}</span><span className="text-xs text-muted">{FIELD_TYPES[t].hint}</span></span></MenuItem>; })}
          </Menu>
        </div>

        {f && (
          <div className="min-w-0 space-y-4 rounded-xl border border-line bg-surface-2/40 p-4" key={f.id}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Name" htmlFor="fe-name"><Input id="fe-name" value={f.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} /></FormField>
              <FormField label="Type" htmlFor="fe-type" hint={f.id === TITLE_FIELD ? 'The title field is always text.' : original && original.type !== f.type ? 'Existing values are converted where possible when you save.' : undefined}>
                <Select id="fe-type" value={f.type} disabled={f.id === TITLE_FIELD} onChange={(e) => {
                  const type = e.target.value as FieldType; const patch: Partial<Field> = { type };
                  if ((type === 'select' || type === 'multi_select') && !f.options) patch.options = [];
                  if (type === 'number' && !f.numberFormat) patch.numberFormat = 'plain';
                  if (type === 'formula' && f.formula === undefined) patch.formula = '';
                  set(patch);
                }}>{(Object.keys(FIELD_TYPES) as FieldType[]).map((t) => <option key={t} value={t}>{FIELD_TYPES[t].label}</option>)}</Select>
              </FormField>
            </div>
            <FormField label="Description" htmlFor="fe-desc" hint="Shown as a tooltip on the column header."><Input id="fe-desc" value={f.description ?? ''} maxLength={500} onChange={(e) => set({ description: e.target.value || undefined })} /></FormField>

            {(f.type === 'select' || f.type === 'multi_select') && (
              <div>
                <div className="mb-1.5 text-sm font-medium text-ink">Options</div>
                <ul className="space-y-1.5">
                  {(f.options ?? []).map((o, i) => (
                    <li key={o.id} className="flex items-center gap-2">
                      <button type="button" aria-label={`Change colour of ${o.label}`} title="Change colour" onClick={() => set({ options: f.options!.map((x) => x.id === o.id ? { ...x, color: OPTION_COLORS[(OPTION_COLORS.indexOf(x.color) + 1) % OPTION_COLORS.length] } : x) })}
                        className="h-6 w-6 shrink-0 rounded-md border border-line" style={{ background: o.color }} />
                      <Input value={o.label} maxLength={100} aria-label="Option label" className="h-8" onChange={(e) => set({ options: f.options!.map((x) => x.id === o.id ? { ...x, label: e.target.value } : x) })} />
                      <button type="button" className={btn('ghost', 'icon-sm')} aria-label="Move up" disabled={i === 0} onClick={() => { const n = [...f.options!]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; set({ options: n }); }}><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button type="button" className={btn('ghost', 'icon-sm')} aria-label="Move down" disabled={i === f.options!.length - 1} onClick={() => { const n = [...f.options!]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; set({ options: n }); }}><ArrowDown className="h-3.5 w-3.5" /></button>
                      <button type="button" className={btn('danger-ghost', 'icon-sm')} aria-label={`Remove ${o.label}`} onClick={() => set({ options: f.options!.filter((x) => x.id !== o.id) })}><Trash2 className="h-3.5 w-3.5" /></button>
                    </li>
                  ))}
                </ul>
                <button type="button" className={btn('ghost', 'sm', 'mt-1.5')} onClick={() => set({ options: [...(f.options ?? []), { id: rid(), label: `Option ${(f.options?.length ?? 0) + 1}`, color: OPTION_COLORS[(f.options?.length ?? 0) % OPTION_COLORS.length] }] })}><Plus className="h-4 w-4" />Add option</button>
                {original?.options?.some((o) => !f.options?.some((x) => x.id === o.id)) && <p className="mt-1 text-xs text-muted">Records that used a removed option will show it as empty.</p>}
                <div className="mt-2 flex flex-wrap gap-1">{(f.options ?? []).map((o) => <Chip key={o.id} label={o.label} color={o.color} />)}</div>
              </div>
            )}
            {f.type === 'number' && (
              <FormField label="Format" htmlFor="fe-num"><Select id="fe-num" value={f.numberFormat ?? 'plain'} onChange={(e) => set({ numberFormat: e.target.value as Field['numberFormat'] })}>
                <option value="plain">Number (1,234.5)</option><option value="integer">Whole number (1,235)</option><option value="raw">Without separators (years, IDs: 2024)</option><option value="percent">Percentage (0.25 → 25%)</option><option value="euro">Euro (€1,234.50)</option>
              </Select></FormField>
            )}
            {f.type === 'date' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.withEnd} onChange={(e) => set({ withEnd: e.target.checked })} className="h-4 w-4 accent-[var(--primary)]" />Allow an end date (date ranges)</label>}
            {f.type === 'relation' && (
              <FormField label="Links to records of" htmlFor="fe-rel" hint="Only databases you can open are listed. People only see related records they have access to.">
                <Select id="fe-rel" value={f.relationDb ?? ''} onChange={(e) => set({ relationDb: e.target.value || null })}>
                  <option value="">This database</option>
                  {databases.filter((d) => d.id !== dbId).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                </Select>
              </FormField>
            )}
            {f.type === 'formula' && (
              <div>
                <FormField label="Formula" htmlFor="fe-formula" hint="Refer to fields with {Field name}. Calculated in the browser; never stored.">
                  <Textarea id="fe-formula" ref={insertRef} rows={3} value={f.formula ?? ''} maxLength={1000} spellCheck={false} className="font-mono text-[13px]" onChange={(e) => set({ formula: e.target.value })} />
                </FormField>
                {errors[f.id] ? <p className="mt-1 text-xs text-danger" role="alert">{errors[f.id]}</p> : f.formula ? <p className="mt-1 text-xs text-success">Formula looks good.</p> : null}
                <div className="mt-2 flex flex-wrap gap-1">
                  {draft.filter((x) => x.id !== f.id && x.type !== 'formula').map((x) => (
                    <button key={x.id} type="button" className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-xs text-ink-2 hover:border-primary hover:text-primary"
                      onClick={() => { const el = insertRef.current; const ins = `{${x.name}}`; const cur = f.formula ?? ''; const at = el?.selectionStart ?? cur.length; set({ formula: cur.slice(0, at) + ins + cur.slice(el?.selectionEnd ?? at) }); requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + ins.length, at + ins.length); }); }}>
                      {x.name}
                    </button>
                  ))}
                </div>
                <details className="mt-3 rounded-lg border border-line bg-surface px-3 py-2 text-xs">
                  <summary className="cursor-pointer font-medium text-ink-2"><Info className="mr-1 inline h-3.5 w-3.5" />Functions and operators</summary>
                  <p className="mt-2 text-muted">Operators: + − × (*) ÷ (/) % = != &lt; &lt;= &gt; &gt;= &amp;&amp; || ! · Text in "double quotes".</p>
                  <dl className="mt-2 grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-[auto_1fr]">{FUNCTIONS.map(([k, v]) => <Fragment key={k}><dt className="font-mono text-ink">{k}</dt><dd className="text-muted">{v}</dd></Fragment>)}</dl>
                  <p className="mt-2 text-muted">Example: <code className="font-mono">if({'{'}Year{'}'} &gt;= 2020, "Recent", "Older")</code></p>
                </details>
              </div>
            )}
            {f.id !== TITLE_FIELD && (
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                <button type="button" className={btn('ghost', 'sm')} onClick={() => moveBy(f.id, -1)} disabled={draft.findIndex((x) => x.id === f.id) <= 1}><ArrowUp className="h-4 w-4" />Move up</button>
                <button type="button" className={btn('ghost', 'sm')} onClick={() => moveBy(f.id, 1)} disabled={draft.findIndex((x) => x.id === f.id) >= draft.length - 1}><ArrowDown className="h-4 w-4" />Move down</button>
                <button type="button" className={btn('danger-ghost', 'sm', 'ml-auto')} onClick={() => {
                  if (!window.confirm(`Remove the field “${f.name}”? Its values are hidden from every view. You can bring the field back from the database history.`)) return;
                  const i = draft.findIndex((x) => x.id === f.id); setDraft((d) => d.filter((x) => x.id !== f.id)); setSel(draft[Math.max(0, i - 1)].id);
                }}><Trash2 className="h-4 w-4" />Remove field</button>
              </div>
            )}
          </div>
        )}
      </div>
      {Object.keys(errors).length > 0 && <Notice tone="warning" className="mt-4">Fix the fields marked with a red dot before saving.</Notice>}
      <div className="mt-5 flex items-center justify-end gap-2">
        {dirty && <span className="mr-auto text-xs text-muted">Unsaved changes</span>}
        <button type="button" className={btn('ghost')} onClick={() => onOpenChange(false)}>Cancel</button>
        <button type="button" className={btn('primary')} disabled={!dirty || saving || Object.keys(errors).length > 0}
          onClick={async () => { setSaving(true); const ok = await onSave(draft.map((x) => ({ ...x, name: x.name.trim() }))); setSaving(false); if (ok) onOpenChange(false); }}>
          {saving ? 'Saving…' : 'Save fields'}
        </button>
      </div>
    </Dialog>
  );
}
