'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LayoutGrid, ChevronUp, ChevronDown, Eye, EyeOff } from 'lucide-react';
import { Dialog } from '@/components/ui-client';
import { Button, btn } from '@/components/ui';
import { secondaryWidgets } from '@/lib/home-widgets';
import { saveHomeLayout } from './settings/actions';

/** Optional homepage customisation; the default layout works without any configuration. */
export function HomeCustomise({ widgets, hidden: h0, order: o0, defaults }: { widgets: { key: string; label: string }[]; hidden: string[]; order: string[]; defaults: string[] }) {
  const [hidden, setHidden] = useState(new Set(h0));
  const [order, setOrder] = useState(o0.length ? o0 : widgets.map((w) => w.key));
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const router = useRouter();
  const label = (k: string) => widgets.find((w) => w.key === k)?.label ?? k;
  const move = (i: number, d: number) => setOrder((o) => { const n = [...o]; const j = i + d; if (j < 0 || j >= n.length) return o; [n[i], n[j]] = [n[j], n[i]]; return n; });
  return (
    <Dialog open={open} onOpenChange={v => { setOpen(v); if (v) { setOrder(o0); setHidden(new Set(h0)); setError(''); } }} title="Customise your homepage" description="Phones follow this list. On larger screens each column follows its own order."
      trigger={<button className={btn('secondary', 'md')}>Customise</button>}>
      <div className="mb-4 hidden grid-cols-[1.55fr_1fr] gap-2 rounded-xl bg-surface-2 p-3 lg:grid" aria-label="Desktop preview">
        {[false, true].map(right => (
          <ol key={String(right)} className="space-y-1 text-xs" aria-label={right ? 'Right column' : 'Left column'}>
            {order.filter(k => k !== 'documents' && secondaryWidgets.has(k) === right && !hidden.has(k)).map(k =>
              <li key={k} className="truncate rounded-md border border-line bg-surface px-2 py-1">{label(k)}</li>)}
          </ol>
        ))}
        {order.includes('documents') && !hidden.has('documents') && <p className="col-span-2 truncate border border-line bg-surface px-2 py-1 text-xs">{label('documents')} (full width)</p>}
      </div>
      <ul className="space-y-1">
        {order.map((k, i) => (
          <li key={k} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2">
            <button className="rounded p-1 text-muted hover:bg-surface-2" onClick={() => setHidden((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; })} aria-label={hidden.has(k) ? `Show ${label(k)}` : `Hide ${label(k)}`}>
              {hidden.has(k) ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4 text-primary" />}
            </button>
            <span className={`flex-1 text-sm ${hidden.has(k) ? 'text-muted line-through' : 'text-ink'}`}>{label(k)}</span>
            <span className="text-xs text-muted">{secondaryWidgets.has(k) ? 'Right' : 'Left'}</span>
            <button className="rounded p-1 text-muted hover:bg-surface-2" onClick={() => move(i, -1)} disabled={!i} aria-label={"Move up " + label(k)}><ChevronUp className="h-4 w-4" /></button>
            <button className="rounded p-1 text-muted hover:bg-surface-2" onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label={"Move down " + label(k)}><ChevronDown className="h-4 w-4" /></button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
      <div className="mt-5 flex justify-between">
        <Button variant="ghost" onClick={() => { setHidden(new Set(defaults)); setOrder(widgets.map((w) => w.key)); }}>Reset to default</Button>
        <Button variant="primary" disabled={pending} onClick={() => start(async () => { const reset = widgets.every((w, i) => w.key === order[i] && defaults.includes(w.key) === hidden.has(w.key));
          const result = await saveHomeLayout(reset ? null : { hidden: [...hidden], order });
          if (!result.ok) return setError(result.error);
          setOpen(false); router.refresh(); })}>Save layout</Button>
      </div>
    </Dialog>
  );
}
