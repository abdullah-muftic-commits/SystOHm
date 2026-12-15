'use client';
import { useEffect, useState } from 'react';
import { Save, RotateCcw, Eye, PencilLine } from 'lucide-react';
import { ActionForm, SubmitButton } from '@/components/ui-client';
import { Textarea, btn } from '@/components/ui';
import { savePublicPages, previewMarkdown } from '../actions';
import { cn } from '@/lib/utils';

type Pages = { privacyNotice: string; helpIntro: string; guestWelcome: string };
const META: { key: keyof Pages; label: string; hint: string; where: string; markdown: boolean; max: number }[] = [
  { key: 'privacyNotice', label: 'Privacy notice', hint: 'Shown at /privacy, before sign-in and in Settings. Placeholders such as {{trashDays}} or {{auditYears}} are replaced by the current retention settings.', where: '/privacy', markdown: true, max: 50_000 },
  { key: 'helpIntro', label: 'Help introduction', hint: 'Shown at the top of the Help page.', where: '/help', markdown: true, max: 10_000 },
  { key: 'guestWelcome', label: 'Guest welcome', hint: 'One or two sentences shown to external guests on their landing page. Plain text.', where: '/guest', markdown: false, max: 5_000 },
];

export function PublicPagesEditor({ pages, defaults }: { pages: Pages; defaults: Pages }) {
  const [tab, setTab] = useState<keyof Pages>('privacyNotice');
  const [v, setV] = useState(pages);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [html, setHtml] = useState('');
  const meta = META.find((m) => m.key === tab)!;
  const dirty = (Object.keys(v) as (keyof Pages)[]).some((k) => v[k] !== pages[k]);

  useEffect(() => {
    if (mode !== 'preview' || !meta.markdown) return;
    let live = true;
    previewMarkdown(v[tab]).then((r) => { if (live) setHtml(r.ok ? r.data ?? '' : `<p>${r.error ?? 'Preview failed.'}</p>`); });
    return () => { live = false; };
  }, [mode, tab, v, meta.markdown]);

  return (
    <ActionForm action={savePublicPages} className="space-y-4">
      {/* All three texts are submitted together, so switching tabs never loses edits. */}
      {META.map((m) => <input key={m.key} type="hidden" name={m.key} value={v[m.key]} />)}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Page" className="flex gap-1 rounded-xl bg-surface-2 p-1">
          {META.map((m) => (
            <button key={m.key} role="tab" type="button" aria-selected={tab === m.key} onClick={() => setTab(m.key)}
              className={cn('rounded-lg px-3 py-1.5 text-sm transition', tab === m.key ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-2 hover:text-ink')}>
              {m.label}{v[m.key] !== pages[m.key] && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle"><span className="sr-only">(unsaved)</span></span>}
            </button>
          ))}
        </div>
        {meta.markdown && (
          <div className="flex gap-1">
            <button type="button" onClick={() => setMode('edit')} aria-pressed={mode === 'edit'} className={btn(mode === 'edit' ? 'secondary' : 'ghost', 'sm')}><PencilLine className="h-3.5 w-3.5" />Write</button>
            <button type="button" onClick={() => setMode('preview')} aria-pressed={mode === 'preview'} className={btn(mode === 'preview' ? 'secondary' : 'ghost', 'sm')}><Eye className="h-3.5 w-3.5" />Preview</button>
          </div>
        )}
      </div>
      <p className="text-sm text-muted">{meta.hint} <a href={meta.where} target="_blank" className="text-primary hover:underline">Open the live page</a></p>
      {mode === 'preview' && meta.markdown ? (
        <div className="prose-sc min-h-80 animate-fade-in rounded-2xl border border-line bg-surface p-6 [&_table]:w-full [&_table]:text-sm [&_td]:border-t [&_td]:border-line [&_td]:p-2 [&_th]:p-2 [&_th]:text-left" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <Textarea aria-label={meta.label} value={v[tab]} maxLength={meta.max} onChange={(e) => setV({ ...v, [tab]: e.target.value })}
          className={cn('font-mono text-xs leading-relaxed', meta.markdown ? 'min-h-[28rem]' : 'min-h-28')} />
      )}
      {meta.markdown && mode === 'edit' && <p className="text-xs text-muted">Formatting: <code>## Heading</code>, <code>**bold**</code>, <code>- list</code>, <code>[link](https://…)</code>, tables. HTML is shown as text, not rendered.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        <button type="button" className={btn('ghost', 'sm')} onClick={() => setV({ ...v, [tab]: defaults[tab] })}><RotateCcw className="h-3.5 w-3.5" />Use default text for “{meta.label}”</button>
        <div className="flex items-center gap-3">{dirty && <span className="text-xs text-accent">Unsaved changes</span>}<SubmitButton size="sm"><Save className="h-3.5 w-3.5" />Save pages</SubmitButton></div>
      </div>
    </ActionForm>
  );
}
