import Link from 'next/link';
import { Search as SearchIcon, User, MessageSquare, ShieldCheck } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { search } from '@/lib/search';
import { PageHeader, Card, EmptyState, GroupTag, Input, Select, Kbd } from '@/components/ui';
import { KindIcon, KindLabel } from '@/components/items';
import { fmtDay } from '@/lib/time';

export const metadata = { title: 'Search' };

const KINDS: [string, string][] = [['all', 'Everything'], ['document', 'Documents'], ['file', 'Files'], ['task', 'Tasks'], ['meeting', 'Meetings'], ['decision', 'Decisions'],
  ['deliverable', 'Deliverables'], ['collab_request', 'Requests'], ['announcement', 'Announcements'], ['project', 'Projects'], ['map', 'Maps'], ['message', 'Messages'], ['person', 'People']];

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const q = (sp.q ?? '').trim();
  const kind = KINDS.some(([k]) => k === sp.kind) ? sp.kind! : 'all';
  const date = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
  const groupId = sp.group && /^[0-9a-f-]{36}$/.test(sp.group) ? sp.group : undefined;
  const [groups, all] = await Promise.all([
    asUser(u.id, (tx) => tx<{ id: string; code: string; name: string }[]>`select id, code, name from groups where archived_at is null order by sort_order`),
    q ? search(u, q, { limit: 120, groupId, from: date(sp.from), to: date(sp.to) }) : Promise.resolve([]),
  ]);
  const results = kind === 'all' ? all.slice(0, 60) : all.filter((r) => r.kind === kind);
  const counts = new Map<string, number>();
  all.forEach((r) => counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1));
  const qs = (o: Record<string, string | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ q: sp.q, kind: sp.kind, group: sp.group, from: sp.from, to: sp.to, ...o })) if (v && v !== 'all') p.set(k, v); return `/search?${p}`; };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader icon={<SearchIcon />} eyebrow="Find anything" title="Search" subtitle={<>Documents, files, tasks, meetings, decisions, messages and people. Tip: press <Kbd>Ctrl</Kbd> <Kbd>K</Kbd> anywhere for quick search.</>} />
      <form role="search" className="mb-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]">
        {kind !== 'all' && <input type="hidden" name="kind" value={kind} />}
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input name="q" defaultValue={q} autoFocus placeholder='Try "scoping review" or "Delphi -survey"' aria-label="Search terms" className="h-10 pl-9 text-[15px]" />
        </div>
        <Select name="group" defaultValue={groupId ?? ''} aria-label="Owning group" className="h-10 w-auto max-w-44"><option value="">Any group</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}</Select>
        <Input type="date" name="from" defaultValue={date(sp.from)} aria-label="Changed after" className="h-10 w-auto" />
        <Input type="date" name="to" defaultValue={date(sp.to)} aria-label="Changed before" className="h-10 w-auto" />
        <button className="h-10 rounded-lg bg-primary px-5 text-sm font-medium text-primary-fg transition hover:bg-primary-hover">Search</button>
      </form>
      {q && (
        <nav className="mb-5 flex flex-wrap gap-1.5" aria-label="Result type">
          {KINDS.filter(([k]) => k === 'all' || counts.get(k)).map(([k, l]) => (
            <Link key={k} href={qs({ kind: k })} aria-current={k === kind ? 'page' : undefined}
              className={`rounded-sm border px-3 py-1 text-xs font-medium transition ${k === kind ? 'border-transparent bg-ink text-surface' : 'border-line text-ink-2 hover:border-line-strong'}`}>
              {l} <span className="opacity-60">{k === 'all' ? all.length : counts.get(k)}</span>
            </Link>
          ))}
        </nav>
      )}
      {!q ? (
        <EmptyState icon={<SearchIcon />} title="What are you looking for?">Use quotes for exact phrases and a minus sign to exclude words. Results only ever include items you are allowed to open.</EmptyState>
      ) : results.length === 0 ? (
        <EmptyState icon={<SearchIcon />} title={`No results for “${q}”`}>Check the spelling, try fewer words or remove filters.</EmptyState>
      ) : (
        <Card className="divide-y divide-line overflow-hidden">
          {results.map((r, i) => (
            <Link key={`${r.kind}-${r.id}`} href={r.href} className="group flex gap-3 px-4 py-3 transition hover:bg-surface-2 animate-rise" style={{ animationDelay: `${Math.min(i, 15) * 20}ms` }}>
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted group-hover:bg-surface-3">
                {r.kind === 'person' ? <User className="h-4 w-4" /> : r.kind === 'message' ? <MessageSquare className="h-4 w-4" /> : <KindIcon kind={r.kind} className="h-4 w-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2"><span className="truncate font-medium text-ink group-hover:text-primary">{r.title}</span>{r.group && <GroupTag code={r.group} color={r.color} />}</span>
                {/* Snippets are HTML-escaped server-side; only <mark> highlights are kept. */}
                {r.snippet && <span className="mt-0.5 line-clamp-2 block text-sm text-ink-2 [&_mark]:rounded [&_mark]:bg-ochre-soft [&_mark]:px-0.5 [&_mark]:text-ink" dangerouslySetInnerHTML={{ __html: r.snippet }} />}
                <span className="mt-1 flex gap-2 text-[11px] text-muted">{r.kind === 'person' ? 'Person' : r.kind === 'message' ? 'Message' : <KindLabel kind={r.kind} />}{r.updatedAt && <span>· {fmtDay(r.updatedAt)}</span>}</span>
              </span>
            </Link>
          ))}
        </Card>
      )}
      {q && <p className="mt-4 flex items-center gap-1.5 text-xs text-muted"><ShieldCheck className="h-3.5 w-3.5" />Search runs with your permissions: restricted items are excluded from results, snippets and counts.</p>}
    </div>
  );
}
