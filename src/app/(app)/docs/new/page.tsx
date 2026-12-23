import { FilePlus2 } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { PageHeader, Card, Field, Input, Select, Textarea } from '@/components/ui';
import { SubmitButton } from '@/components/ui-client';
import { createDocument } from '../actions';
import { TemplatePicker } from './template-picker';

export const metadata = { title: 'New document' };

export default async function NewDoc({ searchParams }: { searchParams: Promise<{ group?: string; template?: string; project?: string; folder?: string }> }) {
  const sp = await searchParams;
  const u = await requireMember();
  const settings = await getSettings();
  const { templates, projects } = await asUser(u.id, async (tx) => ({
    templates: await tx<{ key: string; name: string; description: string | null; isSystem: boolean }[]>`select key, name, description, is_system from templates where kind = 'document' and archived_at is null order by is_system desc, name`,
    projects: await tx<{ id: string; title: string }[]>`select r.id, r.title from resources r where r.kind = 'project' and r.deleted_at is null and app.resource_level(r.id) >= 3 order by r.title`,
  }));
  const groups = u.groups.filter((g) => g.role !== 'observer');
  const defaultGroup = sp.group && groups.some((g) => g.groupId === sp.group) ? sp.group : groups[0]?.groupId ?? '';
  return (
    <div className="max-w-5xl">
      <PageHeader icon={<FilePlus2 />} eyebrow="Documents" title="New document" subtitle="Start from a template or a blank page. You can change sharing at any time." />
      <form action={createDocument} className="space-y-6">
        <TemplatePicker templates={templates} initial={sp.template ?? ''} />
        <Card className="space-y-4 p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Title" required className="sm:col-span-2"><Input name="title" required placeholder="e.g. Scoping review protocol — draft" autoFocus /></Field>
            <Field label="Working Group" hint="The group that owns and manages the document">
              <Select name="group_id" defaultValue={defaultGroup}>
                <option value="">None — personal document</option>
                {groups.map((g) => <option key={g.groupId} value={g.groupId}>{g.code} · {g.name}</option>)}
              </Select>
            </Field>
            <Field label="Who can see it">
              <Select name="visibility" defaultValue="group">
                <option value="group">Members of the Working Group</option>
                <option value="private">Only me (and people I add)</option>
                <option value="project">Project team</option>
                <option value="action">The whole Action</option>
              </Select>
            </Field>
            <Field label="Category"><Select name="category" defaultValue=""><option value="">—</option>{settings.repository_categories.items.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label="Project (optional)"><Select name="project_id" defaultValue={sp.project ?? ''}><option value="">—</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select></Field>
            <Field label="Short description (optional)" className="sm:col-span-2"><Textarea name="description" className="min-h-16" /></Field>
          </div>
          {sp.folder && <input type="hidden" name="folder_id" value={sp.folder} />}
          <div className="flex justify-end"><SubmitButton>Create document</SubmitButton></div>
        </Card>
      </form>
    </div>
  );
}
