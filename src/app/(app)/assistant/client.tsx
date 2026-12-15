'use client';
import { Fragment, useState, useTransition } from 'react';
import Link from 'next/link';
import { Bot, Search, MessagesSquare, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Select, Textarea, btn } from '@/components/ui';
import { cn } from '@/lib/utils';
import { askAssistant, summariseChannel, type AssistantReply } from './actions';

/** Renders model text as plain paragraphs and lists (no HTML from the model), turning [n] into links to the cited source. */
function Answer({ text, sources }: { text: string; sources: AssistantReply['sources'] }) {
  const cite = (line: string) => line.split(/(\[\d+\])/g).map((part, i) => {
    const m = part.match(/^\[(\d+)\]$/);
    const s = m && sources.find((x) => x.n === Number(m[1]));
    return s ? <a key={i} href={`#src-${s.n}`} title={s.title} className="mx-px rounded-sm bg-primary-soft px-1 font-mono text-[11px] text-primary no-underline hover:bg-primary hover:text-primary-fg">{s.n}</a>
      : <Fragment key={i}>{part.replace(/\*\*(.+?)\*\*/g, '$1')}</Fragment>;
  });
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-ink">
      {blocks.map((b, i) => {
        const lines = b.split('\n').filter(Boolean);
        const heading = lines[0]?.match(/^(?:#{1,4}\s*|\d\.\s*)?\**"?([^*"]+?)"?\**:?$/);
        const items = lines.filter((l) => /^\s*([-*•]|\d+\.)\s+/.test(l));
        if (items.length && items.length >= lines.length - 1) {
          return (
            <div key={i}>
              {items.length < lines.length && heading && <h3 className="eyebrow mb-1.5">{heading[1]}</h3>}
              <ul className="list-disc space-y-1 pl-5">{items.map((l, j) => <li key={j}>{cite(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''))}</li>)}</ul>
            </div>
          );
        }
        if (lines.length === 1 && heading && b.length < 80) return <h3 key={i} className="eyebrow pt-1">{heading[1]}</h3>;
        return <p key={i}>{lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{cite(l)}</Fragment>)}</p>;
      })}
    </div>
  );
}

function Result({ r }: { r: AssistantReply }) {
  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div>
        {r.answer ? (
          <article className="border border-line bg-surface p-5" aria-live="polite">
            <div className="mb-3 flex items-center gap-2 border-b border-line pb-3 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
              <Bot className="h-3.5 w-3.5" />AI-generated draft · check the cited sources
            </div>
            <Answer text={r.answer} sources={r.sources} />
            <p className="mt-4 border-t border-line pt-3 text-xs text-muted">This text is not a decision, approved minutes or an assigned task. To act on it, create the decision, minutes or task yourself.</p>
          </article>
        ) : r.notice ? (
          <p className="flex items-start gap-2 border border-l-[3px] border-line border-l-ochre bg-surface px-4 py-3 text-sm text-ink-2" aria-live="polite"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-ochre" />{r.notice}</p>
        ) : null}
        {r.answer && r.notice && <p className="mt-2 text-xs text-muted">{r.notice}</p>}
      </div>
      <aside aria-label="Sources">
        <h3 className="eyebrow mb-2">Sources {r.sources.length > 0 && `(${r.sources.length})`}</h3>
        {r.sources.length === 0 ? <p className="text-sm text-muted">None.</p> : (
          <ol className="divide-y divide-line border border-line bg-surface">
            {r.sources.map((s) => (
              <li key={s.n} id={`src-${s.n}`} className="row-archival flex gap-3 px-3 py-2 text-sm target:bg-primary-soft">
                <span className="font-mono text-[11px] text-muted">{s.n}</span>
                <Link href={s.href} className="min-w-0 flex-1 text-ink hover:underline">{s.title}<span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-muted">{s.kind.replace(/_/g, ' ')}{s.group ? ` · ${s.group}` : ''}</span></Link>
              </li>
            ))}
          </ol>
        )}
        {r.withheld > 0 && <p className="mt-2 text-xs text-muted">{r.withheld} matching item{r.withheld === 1 ? ' was' : 's were'} not sent to the model because of {r.withheld === 1 ? 'its' : 'their'} classification or because {r.withheld === 1 ? 'it is' : 'they are'} a private conversation.</p>}
      </aside>
    </div>
  );
}

export function AssistantClient({ enabled, reason, providerNote, channels }: {
  enabled: boolean; reason: string | null; providerNote: string; channels: { id: string; title: string; group: string | null }[];
}) {
  const [tab, setTab] = useState<'ask' | 'summarise'>('ask');
  const [q, setQ] = useState('');
  const [channel, setChannel] = useState(channels[0]?.id ?? '');
  const [days, setDays] = useState(7);
  const [reply, setReply] = useState<AssistantReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = (fn: () => ReturnType<typeof askAssistant>) => start(async () => {
    setError(null);
    const r = await fn();
    if (r.ok) setReply(r.data!); else { setReply(null); setError(r.error); }
  });
  const tabCls = (on: boolean) => cn('inline-flex h-9 items-center gap-2 border-b-2 px-3 text-sm transition-colors', on ? 'border-primary font-medium text-ink' : 'border-transparent text-muted hover:text-ink');
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 border border-line bg-surface px-4 py-3 text-xs text-ink-2">
        <ShieldCheck className="h-4 w-4 text-primary" />
        <span>Uses only what you can open. {providerNote}</span>
        {!enabled && reason && <span className="text-ochre">{reason}</span>}
      </div>
      <div role="tablist" aria-label="Assistant tasks" className="mb-4 flex border-b border-line">
        <button role="tab" aria-selected={tab === 'ask'} className={tabCls(tab === 'ask')} onClick={() => { setTab('ask'); setReply(null); setError(null); }}><Search className="h-4 w-4" />Ask the knowledge base</button>
        <button role="tab" aria-selected={tab === 'summarise'} className={tabCls(tab === 'summarise')} onClick={() => { setTab('summarise'); setReply(null); setError(null); }} disabled={!enabled}><MessagesSquare className="h-4 w-4" />Summarise a discussion</button>
      </div>
      {tab === 'ask' ? (
        <form onSubmit={(e) => { e.preventDefault(); go(() => askAssistant(q)); }} className="space-y-3">
          <label htmlFor="assistant-q" className="sr-only">Your question</label>
          <Textarea id="assistant-q" rows={3} value={q} onChange={(e) => setQ(e.target.value)} placeholder="For example: Which screening tools are we considering for the scoping review?"
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(() => askAssistant(q)); } }} />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted">{enabled ? 'Answers cite numbered sources. Ctrl+Enter to send.' : 'Without an AI model, you get the most relevant sources you can open.'}</span>
            <button className={btn('primary')} disabled={pending || q.trim().length < 3}>{pending ? 'Working…' : enabled ? 'Ask' : 'Find sources'}</button>
          </div>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); go(() => summariseChannel(channel, days)); }} className="flex flex-wrap items-end gap-3">
          <label className="min-w-[16rem] flex-1 text-sm"><span className="mb-1 block font-medium text-ink">Channel</span>
            <Select value={channel} onChange={(e) => setChannel(e.target.value)}>{channels.map((c) => <option key={c.id} value={c.id}>#{c.title}{c.group ? ` (${c.group})` : ''}</option>)}</Select></label>
          <label className="text-sm"><span className="mb-1 block font-medium text-ink">Period</span>
            <Select value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={1}>Last day</option><option value={7}>Last 7 days</option><option value={14}>Last 14 days</option><option value={30}>Last 30 days</option></Select></label>
          <button className={btn('primary')} disabled={pending || !channel}>{pending ? 'Working…' : 'Summarise'}</button>
        </form>
      )}
      {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
      {reply && <Result r={reply} />}
    </div>
  );
}
