import Link from 'next/link';
import { History, Undo2, Redo2 } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { sys } from '@/lib/db';
import { SETTING_DEFAULTS } from '@/lib/settings';
import { Card, Badge, EmptyState, Select, Avatar } from '@/components/ui';
import { ActionButton } from '@/components/ui-client';
import { restoreConfig } from '../actions';
import { ago, fmtDateTime } from '@/lib/time';

const LABEL: Record<string, string> = {
  branding: 'Branding', modules: 'Modules', navigation: 'Navigation', categories: 'Categories', metadata_fields: 'Metadata fields', task_statuses: 'Task statuses',
  task_priorities: 'Task priorities', approval_workflow: 'Approval workflow', email_templates: 'Email templates', storage: 'Storage limits', retention: 'Retention',
  registration: 'Registration', archival_mode: 'Archival mode', ai: 'AI assistant', pages: 'Public pages', dashboards: 'Dashboards',
};

type Change = { path: string; from: string; to: string };
const show = (v: unknown) => {
  if (v === undefined) return '—';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  if (typeof v === 'string' && v.startsWith('data:image/')) return '[image]';
  return s.length > 140 ? `${s.slice(0, 140)}…` : s;
};
/** Flattens both values and lists the leaf paths that differ (arrays of scalars are compared whole). */
function diff(a: unknown, b: unknown, path = '', out: Change[] = []): Change[] {
  const obj = (x: unknown) => x !== null && typeof x === 'object' && !(Array.isArray(x) && x.every((e) => e === null || typeof e !== 'object'));
  if (obj(a) && obj(b)) {
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    for (const k of keys) diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], path ? `${path}.${k}` : k, out);
  } else if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ path: path || '(value)', from: show(a), to: show(b) });
  return out;
}

export default async function AdminHistory({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireMember();
  if (!can(u, 'platform.configure')) return <EmptyState title="Not available">Change history requires the “Configure platform” permission.</EmptyState>;
  const key = sp.key && sp.key in SETTING_DEFAULTS ? sp.key : null;
  const before = sp.before && /^\d+$/.test(sp.before) ? sp.before : null;
  const rows = await sys<{ id: string; key: string; oldValue: unknown; newValue: unknown; changedAt: Date; byName: string | null; byId: string | null }[]>`
    select h.id::text, h.key, h.old_value, h.new_value, h.changed_at, coalesce(us.full_name, 'System') as by_name, h.changed_by as by_id
      from config_history h left join profiles us on us.user_id = h.changed_by
     where (${key}::text is null or h.key = ${key}) and (${before}::bigint is null or h.id < ${before}::bigint)
     order by h.id desc limit 51`;
  const more = rows.length > 50;
  const list = rows.slice(0, 50);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-display text-3xl font-semibold text-ink">Change history</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-2">Every configuration change with who made it, when, and the previous value. Restoring saves the chosen value again, so the restore is itself recorded and can be undone. Changes to content (documents, tasks, groups, roles) are in the <Link href="/audit" className="text-primary hover:underline">audit trail</Link>.</p></div>
        <form className="flex gap-2">
          <Select name="key" defaultValue={key ?? ''} aria-label="Setting" className="w-auto"><option value="">All settings</option>{Object.keys(SETTING_DEFAULTS).map((k) => <option key={k} value={k}>{LABEL[k] ?? k}</option>)}</Select>
          <button className="h-9 rounded-lg border border-line px-3 text-sm text-ink-2 hover:bg-surface-2">Filter</button>
        </form>
      </div>
      {list.length === 0 ? <EmptyState icon={<History />} title="No changes yet">Configuration changes made in the admin panel will be listed here.</EmptyState> : (
        <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[19px] before:top-2 before:w-px before:bg-line">
          {list.map((h, i) => {
            const changes = h.newValue === null ? [{ path: '(value)', from: 'custom value', to: 'default' }] : diff(h.oldValue ?? (SETTING_DEFAULTS as Record<string, unknown>)[h.key], h.newValue);
            return (
              <li key={h.id} className="relative flex gap-3 animate-rise" style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}>
                <div className="relative z-10 mt-3"><Avatar name={h.byName ?? "System"} id={h.byId ?? undefined} size={38} ring /></div>
                <Card className="min-w-0 flex-1 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="primary">{LABEL[h.key] ?? h.key}</Badge>
                    <span className="text-sm text-ink"><span className="font-medium">{h.byName}</span> {h.oldValue === null && h.newValue !== null ? 'changed it from the default' : h.newValue === null ? 'reset it to the default' : 'changed it'}</span>
                    <span className="ml-auto text-xs text-muted" title={fmtDateTime(h.changedAt)}>{ago(h.changedAt)}</span>
                  </div>
                  {changes.length > 0 && (
                    <div className="mt-3 overflow-x-auto rounded-lg border border-line">
                      <table className="w-full text-xs"><thead className="bg-surface-2/60 text-left text-muted"><tr><th className="px-3 py-1.5 font-medium">Field</th><th className="px-3 py-1.5 font-medium">Before</th><th className="px-3 py-1.5 font-medium">After</th></tr></thead>
                        <tbody>{changes.slice(0, 12).map((c) => (
                          <tr key={c.path} className="border-t border-line align-top"><td className="px-3 py-1.5 font-mono text-ink-2">{c.path}</td>
                            <td className="px-3 py-1.5"><span className="rounded bg-danger/10 px-1 font-mono text-danger line-through decoration-danger/40">{c.from}</span></td>
                            <td className="px-3 py-1.5"><span className="rounded bg-success/10 px-1 font-mono text-success">{c.to}</span></td></tr>
                        ))}</tbody></table>
                      {changes.length > 12 && <p className="border-t border-line px-3 py-1.5 text-xs text-muted">…and {changes.length - 12} more fields.</p>}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ActionButton action={restoreConfig.bind(null, Number(h.id), 'old')} size="xs" variant="secondary"
                      confirm={`Restore “${LABEL[h.key] ?? h.key}” to the value it had before this change? The current value is kept in the history.`}><Undo2 className="h-3 w-3" />Restore previous value</ActionButton>
                    {i > 0 || before ? <ActionButton action={restoreConfig.bind(null, Number(h.id), 'new')} size="xs" variant="ghost"
                      confirm={`Apply the value “${LABEL[h.key] ?? h.key}” had right after this change?`}><Redo2 className="h-3 w-3" />Re-apply this version</ActionButton> : null}
                  </div>
                </Card>
              </li>
            );
          })}
        </ol>
      )}
      {more && <div className="text-center"><Link href={`/admin/history?${new URLSearchParams({ ...(key ? { key } : {}), before: list[list.length - 1].id })}`} className="text-sm text-primary hover:underline">Older changes</Link></div>}
    </div>
  );
}
