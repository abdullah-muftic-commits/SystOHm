import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Award, FileText, PenLine, MessageSquareQuote, CheckCircle2, CalendarCheck, Flag, Network, GraduationCap, FlaskConical, Sparkles, ExternalLink, Info, Lock } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { loadContributions, groupByCategory, CONTRIBUTION_CATEGORIES, CATEGORY_KEYS, type ContributionCategory, type ContributionItem } from '@/lib/contributions';
import { Card, CardHeader, PageHeader, Avatar, GroupTag, Badge, EmptyState } from '@/components/ui';
import { KindIcon } from '@/components/items';
import { AddEntryButton, EntryControls } from './client';
import { cn } from '@/lib/utils';
import { ExportMenu } from './export-menu';

const ICONS: Record<ContributionCategory, LucideIcon> = {
  authorship: FileText, revision: PenLine, review: MessageSquareQuote, task: CheckCircle2, meeting: CalendarCheck,
  deliverable: Flag, cross_wg: Network, training: GraduationCap, method: FlaskConical, other: Sparkles,
};
const TONES: Record<ContributionCategory, string> = {
  authorship: 'var(--accent)', revision: 'var(--ochre)', review: 'var(--primary)', task: 'var(--success)', meeting: '#3F6E8C',
  deliverable: '#B4536B', cross_wg: '#7A5A9A', training: '#B98A23', method: '#2F6B5E', other: 'var(--muted)',
};

const fmt = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export default async function ContributionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireMember();
  const personId = sp.person && /^[0-9a-f-]{36}$/.test(sp.person) ? sp.person : u.id;
  const me = personId === u.id;
  const view = sp.view === 'timeline' ? 'timeline' : 'category';
  const cat = sp.cat && sp.cat in CONTRIBUTION_CATEGORIES ? (sp.cat as ContributionCategory) : null;

  const d = await asUser(u.id, async (tx) => {
    const [person] = await tx<{ id: string; fullName: string; academicTitle: string | null; institution: string | null; orcid: string | null }[]>`
      select id, full_name, academic_title, institution, orcid from member_directory where id = ${personId}`;
    if (!person) return null;
    const periods = await tx<{ code: string; name: string; startsOn: Date; endsOn: Date }[]>`select code, name, starts_on, ends_on from grant_periods order by starts_on`;
    const period = periods.find((p) => p.code === sp.period) ?? null;
    const items = await loadContributions(tx, personId, { from: period?.startsOn ?? null, to: period ? new Date(new Date(period.endsOn).getTime() + 86_399_000) : null });
    const resourceTitles = new Map<string, string>();
    const ids = items.filter((i) => i.source === 'self' && i.href).map((i) => i.href!.split('/').pop()!).filter((x) => /^[0-9a-f-]{36}$/.test(x));
    if (ids.length) for (const r of await tx<{ id: string; title: string }[]>`select id, title from resources where id = any(${ids}::uuid[])`) resourceTitles.set(r.id, r.title);
    return { person, periods, period, items, resourceTitles };
  });
  if (!d) notFound();
  const { person, periods, period, items } = d;
  const name = [person.academicTitle, person.fullName].filter(Boolean).join(' ');
  const shown = cat ? items.filter((i) => i.category === cat) : items;
  const byCat = groupByCategory(shown);
  const allByCat = groupByCategory(items);
  const credit = new Map<string, Set<string>>();
  for (const i of items) for (const r of i.creditRoles) (credit.get(r) ?? credit.set(r, new Set()).get(r)!).add(i.title);
  const groups = u.groups.filter((g) => g.kind !== 'network').map((g) => ({ groupId: g.groupId, code: g.code, name: g.name }));

  const qs = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const cur: Record<string, string | null> = { person: me ? null : personId, period: sp.period ?? null, cat: sp.cat ?? null, view: sp.view ?? null, ...patch };
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    const s = p.toString();
    return `/contributions${s ? `?${s}` : ''}`;
  };
  const exportQs = new URLSearchParams({ ...(me ? {} : { person: personId }), ...(period ? { period: period.code } : {}) }).toString();

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Scientific contribution record"
        icon={<Award className="h-7 w-7 text-accent" />}
        title={me ? 'My contributions' : (<span className="flex items-center gap-3"><Avatar id={person.id} name={name} size={40} />{name}</span>)}
        subtitle={me
          ? 'A transparent, documented record of your work in the Action — for CVs, reports and authorship discussions. It is a record, never a ranking.'
          : <>Documented contributions you are allowed to see. <Link href={`/people/${person.id}`} className="text-primary hover:underline">View profile</Link></>}
        actions={<div className="flex items-center gap-2"><ExportMenu qs={exportQs} />{me && <AddEntryButton groups={groups} />}</div>}
      />

      <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-ochre/25 bg-[color-mix(in_oklab,var(--ochre)_7%,var(--surface))] p-4 text-sm text-ink-2 animate-rise sm:flex-row sm:items-start">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-ochre" />
        <p>
          This page lists <strong className="text-ink">evidence</strong>, not scores. Messages sent, files uploaded and edit counts are deliberately not shown:
          they do not measure scientific contribution or entitlement to authorship. {me
            ? 'Items come from the platform (documents you started, tasks you completed, attendance recorded by organisers, credits given by editors) and from entries you add yourself.'
            : 'Items on resources you cannot open, and entries the person has kept private, are not shown.'}
        </p>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium uppercase tracking-wider text-muted">Period</span>
        <Link href={qs({ period: null })} className={chip(!period)}>Whole Action</Link>
        {periods.map((p) => <Link key={p.code} href={qs({ period: p.code })} className={chip(period?.code === p.code)} title={`${fmt(p.startsOn)} – ${fmt(p.endsOn)}`}>{p.code}</Link>)}
        <span className="mx-2 hidden h-5 w-px bg-line sm:block" />
        <div className="ml-auto flex rounded-lg border border-line bg-surface p-0.5 text-sm">
          <Link href={qs({ view: null })} className={cn('rounded-md px-3 py-1 transition', view === 'category' ? 'bg-surface-3 text-ink shadow-sm' : 'text-muted hover:text-ink')}>By type</Link>
          <Link href={qs({ view: 'timeline' })} className={cn('rounded-md px-3 py-1 transition', view === 'timeline' ? 'bg-surface-3 text-ink shadow-sm' : 'text-muted hover:text-ink')}>Timeline</Link>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[15rem_1fr]">
        <aside className="space-y-5">
          <nav aria-label="Contribution types" className="space-y-0.5 lg:sticky lg:top-20">
            <Link href={qs({ cat: null })} className={navCls(!cat)}><Award className="h-4 w-4" /><span className="flex-1">All types</span></Link>
            {CATEGORY_KEYS.map((k) => {
              const Icon = ICONS[k];
              const n = allByCat.get(k)!.length;
              return (
                <Link key={k} href={qs({ cat: cat === k ? null : k })} className={cn(navCls(cat === k), n === 0 && cat !== k && 'text-muted')} title={CONTRIBUTION_CATEGORIES[k].help}>
                  <Icon className="h-4 w-4" style={{ color: TONES[k] }} /><span className="flex-1 truncate">{CONTRIBUTION_CATEGORIES[k].label}</span>
                  {n > 0 && <span className="text-xs tabular-nums text-muted">{n}</span>}
                </Link>
              );
            })}
          </nav>
          {credit.size > 0 && (
            <Card className="p-4">
              <h2 className="mb-1 text-sm font-semibold text-ink">CRediT roles</h2>
              <p className="mb-3 text-xs text-muted">Contributor roles recorded on outputs.</p>
              <ul className="space-y-2">
                {[...credit.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([r, outs]) => (
                  <li key={r} className="text-sm"><span className="font-medium text-ink">{r}</span>
                    <span className="block truncate text-xs text-muted" title={[...outs].join(' · ')}>{[...outs].join(' · ')}</span></li>
                ))}
              </ul>
            </Card>
          )}
          {person.orcid && (
            <a href={`https://orcid.org/${person.orcid}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-xs text-muted hover:text-ink">
              <ExternalLink className="h-3.5 w-3.5" />ORCID {person.orcid}</a>
          )}
        </aside>

        <div className="min-w-0">
          {shown.length === 0 ? (
            <EmptyState icon={<Award className="h-8 w-8" />} title={cat ? `No ${CONTRIBUTION_CATEGORIES[cat].label.toLowerCase()} recorded${period ? ` in ${period.code}` : ''}` : 'Nothing recorded yet'}
              action={me ? <AddEntryButton groups={groups} /> : undefined}>
              {me ? 'Contributions appear here as you work on the platform. Add training, talks, reviews and other work it cannot see on its own.' : 'There are no contributions you can see for this person in this period.'}
            </EmptyState>
          ) : view === 'timeline' ? (
            <Timeline items={shown} me={me} groups={groups} titles={d.resourceTitles} />
          ) : (
            <div className="space-y-5">
              {CATEGORY_KEYS.filter((k) => byCat.get(k)!.length > 0).map((k, i) => {
                const Icon = ICONS[k];
                return (
                  <Card key={k} className="overflow-hidden animate-rise" style={{ animationDelay: `${i * 45}ms` }}>
                    <CardHeader
                      icon={<span className="grid h-8 w-8 place-items-center rounded-lg" style={{ background: `color-mix(in oklab, ${TONES[k]} 14%, transparent)` }}><Icon className="h-4 w-4" style={{ color: TONES[k] }} /></span>}
                      title={CONTRIBUTION_CATEGORIES[k].label} subtitle={CONTRIBUTION_CATEGORIES[k].help} />
                    <ul className="divide-y divide-line">
                      {byCat.get(k)!.map((it) => <Row key={it.key} it={it} me={me} groups={groups} titles={d.resourceTitles} />)}
                    </ul>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Timeline({ items, me, groups, titles }: { items: ContributionItem[]; me: boolean; groups: { groupId: string; code: string; name: string }[]; titles: Map<string, string> }) {
  const months = new Map<string, ContributionItem[]>();
  for (const i of items) {
    const k = i.date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    (months.get(k) ?? months.set(k, []).get(k)!).push(i);
  }
  return (
    <ol className="relative space-y-6 border-l-2 border-line pl-6">
      {[...months.entries()].map(([m, list], idx) => (
        <li key={m} className="animate-rise" style={{ animationDelay: `${idx * 40}ms` }}>
          <span className="absolute -left-[7px] mt-1.5 h-3 w-3 rounded-full border-2 border-surface bg-accent" />
          <h3 className="mb-2 font-display text-lg font-semibold text-ink">{m}</h3>
          <Card className="overflow-hidden"><ul className="divide-y divide-line">{list.map((it) => <Row key={it.key} it={it} me={me} groups={groups} titles={titles} showCategory />)}</ul></Card>
        </li>
      ))}
    </ol>
  );
}

function Row({ it, me, groups, titles, showCategory }: { it: ContributionItem; me: boolean; groups: { groupId: string; code: string; name: string }[]; titles: Map<string, string>; showCategory?: boolean }) {
  const Icon = ICONS[it.category];
  const title = it.href ? <Link href={it.href} className="font-medium text-ink hover:text-primary hover:underline">{it.title}</Link> : <span className="font-medium text-ink">{it.title}</span>;
  return (
    <li className="group flex gap-3 px-5 py-3 transition hover:bg-surface-2/50">
      <div className="mt-0.5 shrink-0">
        {it.kind && it.source === 'platform' ? <KindIcon kind={it.kind} className="h-4 w-4 text-muted" /> : <Icon className="h-4 w-4" style={{ color: TONES[it.category] }} />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          {title}
          {it.groupCode && <GroupTag code={it.groupCode} color={it.groupColor} />}
          {showCategory && <Badge>{CONTRIBUTION_CATEGORIES[it.category].label}</Badge>}
          {it.source === 'self' && <Badge tone="ochre" title="Recorded by the member">Self-recorded</Badge>}
          {it.source === 'self' && me && !it.shared && <span className="flex items-center gap-1 text-[11px] text-muted"><Lock className="h-3 w-3" />Private</span>}
        </div>
        {it.detail && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{it.detail}</p>}
        {it.creditRoles.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">{it.creditRoles.map((r) => <span key={r} className="rounded-full bg-primary/8 px-2 py-0.5 text-[11px] text-primary">{r}</span>)}</div>
        )}
        {it.link && <a href={it.link} target="_blank" rel="noreferrer noopener" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"><ExternalLink className="h-3 w-3" />{safeHost(it.link)}</a>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <time className="text-xs tabular-nums text-muted" dateTime={it.date.toISOString()}>{fmt(it.date)}</time>
        {me && it.source === 'self' && it.entryId && (
          <EntryControls groups={groups} v={{
            id: it.entryId, category: it.category, title: it.title, description: it.detail, occurredOn: it.date.toISOString().slice(0, 10),
            groupId: groups.find((g) => g.code === it.groupCode)?.groupId ?? null, resourceId: it.href?.split('/').pop() ?? null,
            resourceTitle: titles.get(it.href?.split('/').pop() ?? '') ?? null, link: it.link ?? null, creditRoles: it.creditRoles, shared: !!it.shared,
          }} />
        )}
      </div>
    </li>
  );
}

function safeHost(u: string) { try { return new URL(u).host; } catch { return u; } }
function chip(on: boolean) { return cn('rounded-sm border px-3 py-1 text-xs transition', on ? 'border-accent/50 bg-accent/10 font-medium text-accent' : 'border-line text-muted hover:border-line-strong hover:text-ink'); }
function navCls(on: boolean) { return cn('flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm transition', on ? 'bg-surface-3 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'); }
