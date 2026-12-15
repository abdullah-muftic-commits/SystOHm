import Link from 'next/link';
import { Fragment } from 'react';

/**
 * Safe lightweight formatting for chat: mentions, links, **bold**, _italic_, `code`, ```code blocks```.
 * Builds React nodes only (never HTML strings), so message text cannot inject markup.
 */
export function RichText({ text }: { text: string }) {
  const blocks = text.split(/```/);
  return (
    <>
      {blocks.map((b, i) => i % 2 === 1
        ? <pre key={i} className="my-1 overflow-x-auto rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[12.5px] text-ink-2">{b.replace(/^\w*\n/, '')}</pre>
        : <Fragment key={i}>{inline(b)}</Fragment>)}
    </>
  );
}

const TOKEN = /(@\[[^\]]{1,120}\]\([0-9a-f-]{36}\))|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])|(\*\*[^*\n]+\*\*)|(`[^`\n]+`)|((?<![\w])_[^_\n]+_(?![\w]))/g;

function inline(s: string) {
  const out: React.ReactNode[] = [];
  let last = 0, k = 0;
  for (const m of s.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > last) out.push(s.slice(last, i));
    const t = m[0];
    if (m[1]) {
      const mm = /@\[([^\]]+)\]\(([0-9a-f-]{36})\)/.exec(t)!;
      out.push(<Link key={k++} href={`/people/${mm[2]}`} className="rounded-md bg-primary-soft px-1 font-medium text-primary hover:underline">@{mm[1]}</Link>);
    } else if (m[2]) {
      const internal = typeof window !== 'undefined' && t.startsWith(window.location.origin);
      out.push(<a key={k++} href={t} className="break-all text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary" {...(internal ? {} : { target: '_blank', rel: 'noopener noreferrer nofollow' })}>{t}</a>);
    } else if (m[3]) out.push(<strong key={k++} className="font-semibold text-ink">{t.slice(2, -2)}</strong>);
    else if (m[4]) out.push(<code key={k++} className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[0.9em] text-accent">{t.slice(1, -1)}</code>);
    else if (m[5]) out.push(<em key={k++}>{t.slice(1, -1)}</em>);
    last = i + t.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

export function plainMentions(s: string) { return s.replace(/@\[([^\]]+)\]\([0-9a-f-]{36}\)/g, '@$1'); }
