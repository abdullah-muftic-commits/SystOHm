'use client';
import { useEffect, useState } from 'react';
import { Dialog as D } from 'radix-ui';
import { ChevronDown, ChevronUp, Link as LinkIcon, Trash2, X } from 'lucide-react';
import { btn } from '@/components/ui';
import { LocalTime, useToast } from '@/components/ui-client';
import { TITLE_FIELD, type DbRecord } from '@/lib/database-model';
import { EditableCell, FIELD_ICONS, ValueEditor, ValueView } from './cells';
import type { DbCtx } from './ctx';

/** Side sheet showing every field of one record, editable in place. */
export function RecordDrawer({ ctx, record, onClose, onStep, onDelete, index, count }: {
  ctx: DbCtx; record: DbRecord | null; onClose: () => void; onStep: (delta: number) => void; onDelete: (id: string) => void; index: number; count: number;
}) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  useEffect(() => { setTitle(String(record?.values[TITLE_FIELD] ?? '')); }, [record?.id, record?.values]);
  const saveTitle = () => { if (record && title !== String(record.values[TITLE_FIELD] ?? '')) ctx.commit(record.id, TITLE_FIELD, title.trim() || null); };
  return (
    <D.Root open={!!record} onOpenChange={(o) => { if (!o) { saveTitle(); onClose(); } }}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-[var(--overlay)] backdrop-blur-[2px] animate-fade-in" />
        <D.Content aria-describedby={undefined}
          onKeyDown={(e) => {
            const tgt = e.target as HTMLElement; if (tgt.closest('input,textarea,select,[contenteditable]')) return;
            if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); saveTitle(); onStep(1); }
            if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); saveTitle(); onStep(-1); }
          }}
          className="fixed bottom-0 right-0 top-0 z-50 flex w-full max-w-xl flex-col border-l border-line bg-surface shadow-lift animate-slide-in-right focus:outline-none">
          {record && (
            <>
              <div className="flex items-center gap-1 border-b border-line px-3 py-2">
                <button type="button" className={btn('ghost', 'icon-sm')} onClick={() => { saveTitle(); onStep(-1); }} disabled={index <= 0} aria-label="Previous record" title="Previous (↑)"><ChevronUp className="h-4 w-4" /></button>
                <button type="button" className={btn('ghost', 'icon-sm')} onClick={() => { saveTitle(); onStep(1); }} disabled={index >= count - 1} aria-label="Next record" title="Next (↓)"><ChevronDown className="h-4 w-4" /></button>
                <span className="text-xs tabular-nums text-muted">{index + 1} of {count}</span>
                <div className="ml-auto flex items-center gap-1">
                  <button type="button" className={btn('ghost', 'icon-sm')} title="Copy link to this record" aria-label="Copy link to this record"
                    onClick={async () => { const url = `${window.location.origin}/databases/${ctx.dbId}?record=${record.id}`; try { await navigator.clipboard.writeText(url); toast('success', 'Link copied'); } catch { toast('info', url); } }}><LinkIcon className="h-4 w-4" /></button>
                  {ctx.editable && <button type="button" className={btn('danger-ghost', 'icon-sm')} aria-label="Delete record" title="Delete record" onClick={() => onDelete(record.id)}><Trash2 className="h-4 w-4" /></button>}
                  <D.Close className={btn('ghost', 'icon-sm')} aria-label="Close"><X className="h-4 w-4" /></D.Close>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto px-6 py-5">
                <D.Title asChild>
                  {ctx.editable
                    ? <textarea value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLElement).blur(); } }}
                        rows={1} placeholder="Untitled" aria-label={ctx.fields[0]?.name ?? 'Title'} className="field-sizing-content w-full resize-none bg-transparent font-display text-2xl font-semibold leading-tight text-ink outline-none placeholder:text-muted/60" />
                    : <h2 className="font-display text-2xl font-semibold leading-tight text-ink">{title || 'Untitled'}</h2>}
                </D.Title>
                <dl className="mt-5 space-y-1">
                  {ctx.fields.filter((f) => f.id !== TITLE_FIELD).map((f) => {
                    const Icon = FIELD_ICONS[f.type];
                    return (
                      <div key={f.id} className="grid grid-cols-[10rem_minmax(0,1fr)] items-start gap-2 rounded-lg py-0.5">
                        <dt className="flex items-center gap-1.5 truncate py-1.5 text-sm text-muted" title={f.description || f.name}><Icon className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{f.name}</span></dt>
                        <dd className="min-w-0 rounded-lg">
                          {f.type === 'rich_text'
                            ? (ctx.editable
                              ? <ValueEditor f={f} value={record.values[f.id]} lk={ctx.lk} groups={ctx.groups} relationOptions={[]} onCommit={(v) => ctx.commit(record.id, f.id, v)} key={record.id + f.id} />
                              : <div className="py-1.5"><ValueView f={f} r={record} fields={ctx.fields} lk={ctx.lk} /></div>)
                            : <EditableCell f={f} r={record} fields={ctx.fields} lk={ctx.lk} editable={ctx.editable} groups={ctx.groups} relationOptions={ctx.relationOptions(f)} className="rounded-lg"
                                addOption={ctx.canSchema ? (l) => ctx.addOption(f.id, l) : undefined} onCommit={(v, l) => ctx.commit(record.id, f.id, v, l)} key={record.id + f.id} />}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
                <p className="mt-8 border-t border-line pt-3 text-xs text-muted">
                  Created{record.createdBy ? ` by ${record.createdBy}` : ''} <LocalTime iso={record.createdAt} /> · Last edited{record.updatedBy ? ` by ${record.updatedBy}` : ''} <LocalTime iso={record.updatedAt} />
                </p>
              </div>
            </>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
