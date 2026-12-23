'use client';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { ActionForm, Dialog, SubmitButton } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { Field, Input, Select, Textarea, btn } from '@/components/ui';
import { createProject } from '@/app/(app)/projects/actions';

export function NewProjectButton({ groups, allGroups, defaultGroup, openInitially }: { groups: { id: string; code: string; name: string }[]; allGroups: { id: string; code: string; name: string }[]; defaultGroup: string | null; openInitially?: boolean }) {
  const [open, setOpen] = useState(!!openInitially);
  const [group, setGroup] = useState(defaultGroup ?? groups[0]?.id ?? '');
  const [shared, setShared] = useState<string[]>([]);
  return (
    <Dialog open={open} onOpenChange={setOpen} wide title="New project" description="A project gives a team its own tasks, documents and members. Share it with other groups to create an intergroup project space."
      trigger={<button className={btn('primary', 'sm')}><Plus className="h-4 w-4" />New project</button>}>
      <ActionForm action={createProject} className="space-y-3">
        <Field label="Name" required><Input name="title" required autoFocus /></Field>
        <Field label="Purpose"><Textarea name="description" className="min-h-16" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Owning group"><Select name="group_id" value={group} onChange={(e) => setGroup(e.target.value)}>{groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}</Select></Field>
          <Field label="Starts"><Input type="date" name="starts_on" /></Field>
          <Field label="Ends"><Input type="date" name="ends_on" /></Field>
        </div>
        <Field label="Also involve these groups (optional)" hint="Members of these groups can see and contribute. No copies are made.">
          <div className="flex flex-wrap gap-2">{allGroups.filter((g) => g.id !== group).map((g) => (
            <label key={g.id} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
              <input type="checkbox" name="shared_groups" value={g.id} checked={shared.includes(g.id)} onChange={(e) => setShared(e.target.checked ? [...shared, g.id] : shared.filter((x) => x !== g.id))} />{g.code}</label>))}</div>
        </Field>
        <Field label="Who can see it">
          <Select name="visibility" defaultValue="group" key={shared.length ? 's' : 'g'}>
            {shared.length ? <option value="selected_groups">Members of the selected groups</option> : <option value="group">Members of the owning group</option>}
            <option value="project">Only the project team (restricted)</option>
            <option value="action">Everyone in the Action</option>
          </Select>
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Lead"><PeoplePicker name="lead_id" single placeholder="You, unless you choose someone" /></Field>
          <Field label="Team members"><PeoplePicker name="members" /></Field>
        </div>
        <div className="flex justify-end"><SubmitButton>Create project</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}
