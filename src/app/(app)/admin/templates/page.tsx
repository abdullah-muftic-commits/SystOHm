import { FileText, Network, LayoutTemplate, Database } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { sys } from '@/lib/db';
import { Card, CardHeader, Badge, EmptyState } from '@/components/ui';
import { TemplateControls, NewTemplateButton, type TemplateRow } from './client';

const KIND: Record<string, { label: string; icon: React.ReactNode; hint: string }> = {
  document: { label: 'Document templates', icon: <FileText className="text-primary" />, hint: 'Offered under Repository → New document, and used for meeting agendas and minutes.' },
  map: { label: 'Systems map templates', icon: <Network className="text-accent" />, hint: 'Starting points for the systems-thinking canvas.' },
  page: { label: 'Page templates', icon: <LayoutTemplate className="text-ochre" />, hint: 'Layouts offered when a working group adds a page.' },
  database: { label: 'Database templates', icon: <Database className="text-info" />, hint: 'Field and view set-ups for custom databases.' },
};

export default async function AdminTemplates() {
  const u = await requireMember();
  if (!can(u, 'templates.manage')) return <EmptyState title="Not available">Managing templates requires the “Manage templates” permission.</EmptyState>;
  const rows = await sys<(Omit<TemplateRow, 'archivedAt'> & { archivedAt: Date | null })[]>`
    select t.id, t.kind, t.key, t.name, t.description, t.is_system, t.archived_at,
           (select count(*)::int from documents d where d.template_key = t.key) as uses
      from templates t order by t.archived_at nulls first, t.is_system desc, t.name`;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-display text-3xl font-semibold text-ink">Templates</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-2">Templates are visible to every member. Archiving a template hides it from “new” menus; items already created from it keep their content.</p></div>
        <NewTemplateButton />
      </div>
      {Object.entries(KIND).map(([kind, meta]) => {
        const list = rows.filter((r) => r.kind === kind);
        return (
          <Card key={kind}>
            <CardHeader icon={meta.icon} title={meta.label} subtitle={meta.hint} />
            {list.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">None yet. Use “New template” to save an existing item as a template.</p> : (
              <ul className="divide-y divide-line">{list.map((t) => (
                <li key={t.id} className={t.archivedAt ? 'flex items-start gap-3 px-5 py-3 opacity-60' : 'flex items-start gap-3 px-5 py-3'}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><span className="font-medium text-ink">{t.name}</span>
                      {t.isSystem && <Badge tone="neutral">Built-in</Badge>}{t.archivedAt && <Badge tone="ochre">Archived</Badge>}</div>
                    {t.description && <p className="mt-0.5 text-sm text-ink-2">{t.description}</p>}
                    <p className="mt-0.5 text-[11px] text-muted"><span className="font-mono">{t.key}</span>{t.kind === 'document' && <> · used for {t.uses} document{t.uses === 1 ? '' : 's'}</>}</p>
                  </div>
                  <TemplateControls t={{ ...t, archivedAt: t.archivedAt?.toISOString() ?? null }} />
                </li>
              ))}</ul>
            )}
          </Card>
        );
      })}
    </div>
  );
}
