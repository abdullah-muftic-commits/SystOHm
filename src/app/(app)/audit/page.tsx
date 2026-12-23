import Link from 'next/link';
import { ScrollText, ShieldCheck, ShieldAlert, Download, Lock, ChevronRight } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { asUser, sys } from '@/lib/db';
import { queryAudit } from '@/lib/audit-query';
import { PageHeader, Card, EmptyState, Input, Select, Badge, Notice, Avatar, btn } from '@/components/ui';
import { fmtDateTime } from '@/lib/time';

export const metadata = { title: 'Audit trail' };

const TYPES = ['resource', 'document', 'decision', 'request', 'task', 'meeting', 'deliverable', 'group', 'user', 'auth', 'role', 'config', 'sharing', 'audit'];

function Value({ v }: { v: unknown }) {
  if (v == null) return <span className="text-muted">—</span>;
  return <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-surface-2 p-2 font-mono text-[11px] leading-relaxed text-ink-2">{JSON.stringify(v, null, 2)}</pre>;
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireMember();
  const full = can(u, 'security.audit_view');
  const scoped = full || u.groups.some((g) => g.role === 'leader' || g.role === 'co_leader');
  const before = sp.before && /^\d+$/.test(sp.before) ? Number(sp.before) : undefined;
  const [rows, groups, chain] = await Promise.all([
    asUser(u.id, (tx) => queryAudit(tx, { type: sp.type, actor: sp.actor, resource: sp.resource, group: sp.group, from: sp.from, to: sp.to, security: sp.security === '1', before, q: sp.q, limit: 100 })),
    asUser(u.id, (tx) => tx<{ id: string; code: string }[]>`select id, code from groups where archived_at is null order by sort_order`),
    full && sp.verify === '1' ? sys<{ ok: boolean; checked: number; firstBadId: number | null }[]>`select * from app.verify_audit_chain()`.then((r) => r[0]) : Promise.resolve(null),
  ]);
  const qs = (o: Record<string, string | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ ...sp, ...o })) if (v) p.set(k, v); return `?${p}`; };
  const exportQs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'before' && k !== 'verify') as [string, string][]).toString();

  return (
    <div className="mx-auto w-full">
      <PageHeader icon={<ScrollText />} eyebrow="Accountability" title="Audit trail"
        subtitle="An append-only record of significant actions. Entries cannot be edited or deleted by anyone using the application, and each entry is chained to the previous one by a cryptographic hash."
        actions={rows.length > 0 ? <a href={`/api/audit/export?${exportQs}`} className={btn('secondary', 'sm')}><Download className="h-4 w-4" />Export CSV</a> : undefined} />

      <Notice className="mb-5" title={full ? 'You can see the full audit trail' : 'What you can see here'}>
        {full ? 'Including security events (sign-ins, role and permission changes, configuration). Exports are themselves recorded.'
          : scoped ? 'Entries about items you manage and about groups you lead. Security events are visible only to authorised administrators.'
          : 'Entries about items you manage. Security events are visible only to authorised administrators.'}
      </Notice>

      {full && (
        <Card className="mb-5 flex flex-wrap items-center gap-4 p-4">
          {chain ? (chain.ok
            ? <><ShieldCheck className="h-6 w-6 text-success" /><div className="flex-1"><div className="font-medium text-ink">Integrity verified</div><div className="text-xs text-muted">All {chain.checked.toLocaleString()} entries match their hash chain. No entry has been altered or removed.</div></div></>
            : <><ShieldAlert className="h-6 w-6 text-danger" /><div className="flex-1"><div className="font-medium text-danger">Integrity check failed</div><div className="text-xs text-muted">The chain breaks at entry #{chain.firstBadId}. Treat this as a security incident and restore from backup (see the recovery guide).</div></div></>)
            : <><ShieldCheck className="h-6 w-6 text-muted" /><div className="flex-1"><div className="font-medium text-ink">Hash-chain verification</div><div className="text-xs text-muted">Recomputes every hash to prove the log has not been tampered with at database level.</div></div></>}
          <Link href={qs({ verify: '1', before: undefined })} className={btn(chain ? 'ghost' : 'secondary', 'sm')}>{chain ? 'Verify again' : 'Verify now'}</Link>
        </Card>
      )}

      <form className="mb-4 flex flex-wrap items-end gap-2">
        <Input name="q" defaultValue={sp.q} placeholder="Search item, person or event…" aria-label="Search the audit trail" className="h-9 w-64" />
        <Select name="type" defaultValue={sp.type ?? ''} aria-label="Event type" className="w-auto"><option value="">All events</option>{TYPES.map((t) => <option key={t} value={t}>{t}.*</option>)}</Select>
        <Select name="group" defaultValue={sp.group ?? ''} aria-label="Group" className="w-auto"><option value="">All groups</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}</Select>
        <Input type="date" name="from" defaultValue={sp.from} aria-label="From" className="h-9 w-auto" />
        <Input type="date" name="to" defaultValue={sp.to} aria-label="To" className="h-9 w-auto" />
        {full && <label className="flex h-9 items-center gap-2 rounded-lg border border-line px-3 text-sm text-ink-2"><input type="checkbox" name="security" value="1" defaultChecked={sp.security === '1'} />Security only</label>}
        {sp.resource && <input type="hidden" name="resource" value={sp.resource} />}
        {sp.actor && <input type="hidden" name="actor" value={sp.actor} />}
        <button className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-fg hover:bg-primary-hover">Filter</button>
        {Object.keys(sp).length > 0 && <Link href="/audit" className="px-2 text-sm text-muted hover:text-ink">Clear</Link>}
      </form>
      {(sp.resource || sp.actor) && <p className="mb-3 text-xs text-muted">Filtered to one {sp.resource ? 'item' : 'person'}. <Link href={qs({ resource: undefined, actor: undefined })} className="text-primary hover:underline">Remove</Link></p>}

      {rows.length === 0 ? (
        <EmptyState icon={<ScrollText />} title="No entries">{scoped ? 'Nothing matches these filters.' : 'There are no audit entries for items you manage yet.'}</EmptyState>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 text-sm transition hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted transition group-open:rotate-90" />
                    <time className="w-36 shrink-0 font-mono text-[11px] text-muted" dateTime={new Date(r.occurredAt).toISOString()}>{fmtDateTime(r.occurredAt, u.timezone, 'd MMM yyyy HH:mm:ss')}</time>
                    <span className="flex w-44 shrink-0 items-center gap-1.5 truncate">{r.actorId ? <Avatar id={r.actorId} name={r.actorName} size={20} /> : null}<span className="truncate text-ink-2">{r.actorName ?? 'System'}</span></span>
                    <code className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] ${r.security ? 'bg-danger-soft text-danger' : 'bg-surface-3 text-ink-2'}`}>{r.eventType}</code>
                    <span className="min-w-0 flex-1 truncate text-ink">{r.resourceTitle ?? ''}</span>
                    {r.groupCode && <Badge className="shrink-0" >{r.groupCode}</Badge>}
                    {r.security && <Lock className="h-3.5 w-3.5 shrink-0 text-danger" aria-label="Security event" />}
                  </summary>
                  <div className="grid grid-cols-1 gap-3 bg-surface-2/40 px-11 pb-4 pt-1 text-xs md:grid-cols-2">
                    <div><div className="mb-1 font-medium text-muted">Before</div><Value v={r.oldValue} /></div>
                    <div><div className="mb-1 font-medium text-muted">After</div><Value v={r.newValue} /></div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted md:col-span-2">
                      <span>Entry #{r.id}</span>
                      {r.resourceId && <Link href={qs({ resource: r.resourceId, before: undefined })} className="text-primary hover:underline">All entries for this item</Link>}
                      {r.actorId && <Link href={qs({ actor: r.actorId, before: undefined })} className="text-primary hover:underline">All entries by this person</Link>}
                      {full && r.ip && <span>IP {r.ip}</span>}
                      <span className="font-mono" title="SHA-256 chain hash">hash {r.hash.slice(0, 16)}…</span>
                    </div>
                  </div>
                </details>
              </li>
            ))}
          </ul>
          {rows.length === 100 && <div className="border-t border-line p-3 text-center"><Link href={qs({ before: String(rows[rows.length - 1].id), verify: undefined })} className="text-sm font-medium text-primary hover:underline">Older entries</Link></div>}
        </Card>
      )}
    </div>
  );
}
