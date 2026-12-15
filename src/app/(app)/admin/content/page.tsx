import { FolderTree, Tags, ListChecks, Stamp } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { sys } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { Card, CardHeader, EmptyState } from '@/components/ui';
import { CategoriesForm, MetadataFieldsEditor, TaskSettingsEditor, WorkflowForm } from './client';

export default async function AdminContent() {
  const u = await requireMember();
  if (!can(u, 'platform.configure')) return <EmptyState title="Only platform administrators can change these settings" />;
  const s = await getSettings();
  const usage = Object.fromEntries((await sys<{ k: string; n: number }[]>`select task_status as k, count(*)::int as n from tasks group by 1`).map((r) => [r.k, r.n]));
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl font-semibold text-ink">Content &amp; workflows</h1>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card><CardHeader icon={<FolderTree className="text-accent" />} title="Repository categories" subtitle="Used to file and filter documents and files." /><div className="px-5 pb-5"><CategoriesForm items={s.repository_categories.items} /></div></Card>
        <Card><CardHeader icon={<Tags className="text-ochre" />} title="Custom metadata fields" subtitle="Extra details recorded for files and documents." /><div className="px-5 pb-5"><MetadataFieldsEditor fields={s.metadata_fields.items} /></div></Card>
        <Card><CardHeader icon={<ListChecks className="text-primary" />} title="Task statuses and priorities" /><div className="px-5 pb-5"><TaskSettingsEditor statuses={s.task_statuses.items} priorities={s.task_priorities.items} usage={usage} /></div></Card>
        <Card><CardHeader icon={<Stamp className="text-success" />} title="Approval workflow" subtitle="How documents move from draft to approved." /><div className="px-5 pb-5"><WorkflowForm v={s.approval_workflow} /></div></Card>
      </div>
    </div>
  );
}
