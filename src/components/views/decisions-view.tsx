import Link from 'next/link';
import { Gavel, Search } from 'lucide-react';
import type { CurrentUser } from '@/lib/auth';
import { can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { listDecisions, DECISION_STATUS, DECISION_TYPES } from '@/lib/decisions';
import { Card, EmptyState, GroupTag, Badge } from '@/components/ui';
import { NewDecisionButton } from './decisions-client';
import { fmtDay } from '@/lib/time';
import { cn } from '@/lib/utils';

export async function DecisionsView({ u, groupId, base, sp }: { u: CurrentUser; groupId?: string; base: string; sp: Record<string, string | undefined> }) {
  const rows = await asUser(u.id, (tx) => listDecisions(tx, { groupId, status: sp.status || undefined, type: sp.type || undefined, q: sp.q }));
  const groups = u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }));
  const qs = (o: Record<string, string | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ status: sp.status, type: sp.type, q: sp.q, ...o })) if (v) p.set(k, v); const s = p.toString(); return s ? `${base}?${s}` : base; };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-xl border border-line bg-surface p-1 text-sm">
          {[['', 'All'], ['draft', 'Drafts'], ['consultation', 'Consultation'], ['voting', 'Voting'], ['approved', 'Approved'], ['superseded', 'Superseded']].map(([k, l]) =>
            <Link key={k} href={qs({ status: k || undefined })} className={cn('rounded-lg px-3 py-1', (sp.status ?? '') === k ? 'bg-primary-soft font-medium text-primary' : 'text-muted hover:text-ink')}>{l}</Link>)}
        </div>
        <form action={base} className="relative">
          {sp.status && <input type="hidden" name="status" value={sp.status} />}
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={sp.q} placeholder="Search decisions" aria-label="Search decisions" className="h-9 w-56 rounded-xl border border-line bg-surface pl-8 pr-3 text-sm outline-none focus:border-primary" />
        </form>
        {groups.length > 0 && <div className="ml-auto"><NewDecisionButton groups={groups} defaultGroup={groupId ?? null} canMc={can(u, 'decisions.approve_mc')} openInitially={sp.new === '1'} /></div>}
      </div>
      {rows.length === 0 ? <EmptyState icon={<Gavel />} title="No decisions recorded">The register keeps a permanent, searchable record of what was decided, by whom, and why.</EmptyState> : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-surface-2/60 text-left text-xs text-muted">
                <tr><th className="px-4 py-2.5 font-medium">Decision</th><th className="px-3 py-2.5 font-medium">Body</th><th className="px-3 py-2.5 font-medium">Type</th><th className="px-3 py-2.5 font-medium">Status</th><th className="px-3 py-2.5 font-medium">Decided</th><th className="px-3 py-2.5 font-medium">Implementation</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((d) => (
                  <tr key={d.id} className="transition-colors hover:bg-surface-2/50">
                    <td className="max-w-md px-4 py-3"><Link href={`/decisions/${d.id}`} className="font-medium text-ink hover:text-primary">{d.title}</Link><div className="font-mono text-[11px] text-muted">{d.code}</div></td>
                    <td className="px-3 py-3"><GroupTag code={d.groupCode} color={d.groupColor} /></td>
                    <td className="px-3 py-3 text-xs text-ink-2">{DECISION_TYPES[d.decisionType]}</td>
                    <td className="px-3 py-3"><Badge tone={DECISION_STATUS[d.decisionStatus]?.tone}>{DECISION_STATUS[d.decisionStatus]?.label}</Badge>
                      {d.decisionStatus === 'voting' && d.votingClosesAt && <div className="mt-0.5 text-[11px] text-muted">closes {fmtDay(d.votingClosesAt)}</div>}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-ink-2">{d.decidedOn ? fmtDay(d.decidedOn) : '—'}</td>
                    <td className="px-3 py-3 text-xs text-ink-2">{d.ownerName ?? '—'}{d.openTasks > 0 && <div className="text-muted">{d.openTasks} open follow-up{d.openTasks > 1 ? 's' : ''}</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
