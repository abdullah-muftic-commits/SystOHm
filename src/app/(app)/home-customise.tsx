'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LayoutGrid, ChevronUp, ChevronDown, Eye, EyeOff } from 'lucide-react';
import { Dialog } from '@/components/ui-client';
import { Button, btn } from '@/components/ui';
import { saveHomeLayout } from './settings/actions';

/** Optional homepage customisation; the default layout works without any configuration. */
export function HomeCustomise({ widgets, hidden: h0, order: o0 }: { widgets: { key: string; label: string }[]; hidden: string[]; order: string[] }) {
  const [hidden, setHidden] = useState(new Set(h0));
  const [order, setOrder] = useState(o0.length ? o0 : widgets.map((w) => w.key));
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const label = (k: string) => widgets.find((w) => w.key === k)?.label ?? k;
  const move = (i: number, d: number) => setOrder((o) => { const n = [...o]; const j = i + d; if (j < 0 || j >= n.length) return o; [n[i], n[j]] = [n[j], n[i]]; return n; });
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Customise your homepage" description="Show, hide and reorder sections. Changes only affect your own homepage."
      trigger={<button className={btn('secondary', 'md')}><LayoutGrid className="h-4 w-4" /> Customise</button>}>
      <ul className="space-y-1">
        {order.map((k, i) => (
          <li key={k} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2">
            <button className="rounded p-1 text-muted hover:bg-surface-2" onClick={() => setHidden((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; })} aria-label={hidden.has(k) ? `Show ${label(k)}` : `Hide ${label(k)}`}>
              {hidden.has(k) ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4 text-primary" />}
            </button>
            <span className={`flex-1 text-sm ${hidden.has(k) ? 'text-muted line-through' : 'text-ink'}`}>{label(k)}</span>
            <button className="rounded p-1 text-muted hover:bg-surface-2" onClick={() => move(i, -1)} aria-label="Move up"><ChevronUp className="h-4 w-4" /></button>
            <button className="rounded p-1 text-muted hover:bg-surface-2" onClick={() => move(i, 1)} aria-label="Move down"><ChevronDown className="h-4 w-4" /></button>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex justify-between">
        <Button variant="ghost" onClick={() => { setHidden(new Set()); setOrder(widgets.map((w) => w.key)); }}>Reset to default</Button>
        <Button variant="primary" disabled={pending} onClick={() => start(async () => { await saveHomeLayout({ hidden: [...hidden], order }); setOpen(false); router.refresh(); })}>Save layout</Button>
      </div>
    </Dialog>
  );
}
