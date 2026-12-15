'use client';
import { useRef, useState } from 'react';
import { Save, RotateCcw } from 'lucide-react';
import { ActionForm, SubmitButton } from '@/components/ui-client';
import { Field, Input, Textarea, btn } from '@/components/ui';
import { saveEmailTemplate } from '../actions';
import { cn } from '@/lib/utils';

const SAMPLE: Record<string, string> = { platform: 'SystOHm Connect', action: 'COST Action CA25122 (SystOHm)', inviter: 'Dr. Jonas Velde', message: 'Looking forward to working with you in WG1.',
  link: 'https://connect.example/…', expires: '28 December 2026', period: 'weekly', items: '• 3 new messages in #wg1-general\n• Task “Draft source list” is due tomorrow', title: 'You were mentioned', body: 'Hanna mentioned you in “Scoping review protocol”.' };
const VARS: Record<string, string[]> = { invitation: ['inviter', 'message', 'link', 'expires'], magic_link: ['link'], digest: ['period', 'items', 'link'], notification: ['title', 'body', 'link'], announcement: ['title', 'body', 'link'] };
const NAMES: Record<string, string> = { invitation: 'Invitation', magic_link: 'Sign-in link', digest: 'Daily / weekly digest', notification: 'Single notification', announcement: 'Important announcement' };
const fill = (t: string) => t.replace(/\{\{(\w+)\}\}/g, (_, k) => SAMPLE[k] ?? `{{${k}}}`);

export function TemplateEditor({ templates, defaults }: { templates: Record<string, { subject: string; body: string }>; defaults: Record<string, { subject: string; body: string }> }) {
  const keys = Object.keys(defaults);
  const [key, setKey] = useState(keys[0]);
  const [v, setV] = useState(templates);
  const body = useRef<HTMLTextAreaElement>(null);
  const cur = v[key] ?? defaults[key];
  const insert = (name: string) => {
    const el = body.current; if (!el) return;
    const s = el.selectionStart, e = el.selectionEnd, t = `{{${name}}}`;
    const next = cur.body.slice(0, s) + t + cur.body.slice(e);
    setV({ ...v, [key]: { ...cur, body: next } });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + t.length, s + t.length); });
  };
  return (
    <div className="grid gap-5 lg:grid-cols-[12rem_1fr]">
      <nav className="flex gap-1 overflow-x-auto lg:flex-col">{keys.map((k) => (
        <button key={k} type="button" onClick={() => setKey(k)} className={cn('whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm transition', k === key ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:bg-surface-2')}>{NAMES[k] ?? k}</button>
      ))}</nav>
      <div className="grid gap-5 xl:grid-cols-2">
        <ActionForm key={key} action={saveEmailTemplate.bind(null, key)} className="space-y-3">
          <Field label="Subject"><Input name="subject" value={cur.subject} onChange={(e) => setV({ ...v, [key]: { ...cur, subject: e.target.value } })} maxLength={200} /></Field>
          <Field label="Text"><Textarea ref={body} name="body" value={cur.body} onChange={(e) => setV({ ...v, [key]: { ...cur, body: e.target.value } })} className="min-h-56 font-mono text-xs" /></Field>
          <div><div className="mb-1 text-xs text-muted">Insert a placeholder</div>
            <div className="flex flex-wrap gap-1">{['platform', 'action', ...(VARS[key] ?? [])].map((n) => <button key={n} type="button" onClick={() => insert(n)} className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-ink-2 transition hover:border-accent hover:text-accent">{`{{${n}}}`}</button>)}</div></div>
          <div className="flex justify-between">
            <button type="button" className={btn('ghost', 'sm')} onClick={() => setV({ ...v, [key]: defaults[key] })}><RotateCcw className="h-3.5 w-3.5" />Default text</button>
            <SubmitButton size="sm"><Save className="h-3.5 w-3.5" />Save template</SubmitButton>
          </div>
        </ActionForm>
        <div>
          <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-muted">Preview with sample values</div>
          <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-soft">
            <div className="border-b border-line bg-surface-2/60 px-4 py-2.5 text-xs text-muted">Subject: <span className="font-medium text-ink">{fill(cur.subject)}</span></div>
            <div className="whitespace-pre-wrap px-4 py-4 text-sm leading-relaxed text-ink-2">{fill(cur.body)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
