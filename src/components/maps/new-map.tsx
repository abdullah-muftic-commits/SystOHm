'use client';
import { useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { ActionForm, Dialog, SubmitButton } from '@/components/ui-client';
import { Field, Input, Select, Textarea, btn } from '@/components/ui';
import { createMap } from '@/app/(app)/maps/actions';
import { cn } from '@/lib/utils';

export function NewMapButton({ groups, templates, types, openInitially, defaultGroup }: { groups: { id: string; code: string; name: string }[]; openInitially?: boolean; defaultGroup?: string | null;
  templates: { key: string; label: string; description: string; type: string; preview: string }[]; types: { key: string; label: string }[] }) {
  const [open, setOpen] = useState(!!openInitially);
  const [tpl, setTpl] = useState('blank');
  const [type, setType] = useState('causal_loop');
  return (
    <Dialog open={open} onOpenChange={setOpen} wide title="New systems map" description="Everyone with edit access can work on the map at the same time. Start blank or from a template."
      trigger={<button className={btn('primary', 'sm')}><Plus className="h-4 w-4" />New map</button>}>
      <ActionForm action={createMap} className="space-y-4">
        <div role="radiogroup" aria-label="Template" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {templates.map((t) => (
            <label key={t.key} className={cn('group cursor-pointer overflow-hidden rounded-xl border transition', tpl === t.key ? 'border-primary ring-2 ring-primary/20' : 'border-line hover:border-line-strong')}>
              <input type="radio" name="template" value={t.key} checked={tpl === t.key} onChange={() => { setTpl(t.key); setType(t.type); }} className="sr-only" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={t.preview} alt="" className="h-20 w-full bg-surface-2 object-contain p-1 transition" />
              <span className="block px-2 py-1.5 text-xs font-medium text-ink">{t.label}</span>
            </label>
          ))}
        </div>
        <Field label="Title" required><Input name="title" required autoFocus placeholder="e.g. Drivers of antimicrobial use in dairy farms" /></Field>
        <Field label="Purpose (optional)"><Textarea name="description" className="min-h-14" placeholder="What question does this map help answer?" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Kind of map"><Select name="map_type" value={type} onChange={(e) => setType(e.target.value)}>{types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</Select></Field>
          <Field label="Group"><Select name="group_id" defaultValue={defaultGroup ?? groups[0]?.id ?? ''}><option value="">No group (personal)</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}</Select></Field>
          <Field label="Visible to"><Select name="visibility" defaultValue="group"><option value="group">Group members</option><option value="action">Whole Action</option><option value="private">Only me (for now)</option></Select></Field>
        </div>
        <div className="flex justify-end"><SubmitButton><Sparkles className="h-4 w-4" />Create map</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}
