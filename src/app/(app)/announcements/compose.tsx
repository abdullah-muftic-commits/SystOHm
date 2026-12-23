'use client';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { ActionForm, Dialog, SubmitButton } from '@/components/ui-client';
import { Field, Input, Select, Textarea, Checkbox, btn } from '@/components/ui';
import { createAnnouncement } from './actions';

export function ComposeAnnouncement({ canAction, groups, defaultGroup, openInitially }: { canAction: boolean; groups: { id: string; code: string; name: string }[]; defaultGroup: string | null; openInitially?: boolean }) {
  const [open, setOpen] = useState(!!openInitially);
  const [scope, setScope] = useState(defaultGroup || !canAction ? 'groups' : 'action');
  const [schedule, setSchedule] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} wide title="New announcement" description="Announcements are for important, one-way updates. Use channels for discussion."
      trigger={<button className={btn('primary', 'sm')}><Plus className="h-4 w-4" />New announcement</button>}>
      <ActionForm action={createAnnouncement} onSuccess={() => setOpen(false)} className="space-y-3">
        <Field label="Title" required><Input name="title" required autoFocus placeholder="e.g. Call for STSM applications is open" /></Field>
        <Field label="Message" required hint="Plain text. Links are clickable. **bold** and _italic_ are supported."><Textarea name="body" required className="min-h-32" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Audience">
            <Select name="scope" value={scope} onChange={(e) => setScope(e.target.value)}>
              {canAction && <option value="action">Everyone in the Action</option>}
              <option value="groups">Specific groups</option>
            </Select>
          </Field>
          <Field label="Importance"><Select name="importance" defaultValue="normal"><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option></Select></Field>
        </div>
        {scope === 'groups' && (
          <Field label="Groups" hint="The first group selected owns the announcement.">
            <div className="flex flex-wrap gap-2">{groups.map((g) => (
              <label key={g.id} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
                <input type="checkbox" name="groups" value={g.id} defaultChecked={g.id === defaultGroup} />{g.code}
              </label>))}</div>
          </Field>
        )}
        <div className="space-y-2 rounded-xl bg-surface-2/60 p-3">
          <Checkbox name="requires_ack" label="Ask people to acknowledge" hint="Leaders can see who has acknowledged it." />
          <Checkbox name="send_email" label="Also send by email" hint="Respects each person’s email preferences." />
          <Checkbox checked={schedule} onChange={(e) => setSchedule(e.target.checked)} label="Schedule for later" />
          {schedule && <Input type="datetime-local" name="publish_at" required className="max-w-60" />}
        </div>
        <div className="flex justify-end"><SubmitButton>{schedule ? 'Schedule' : 'Publish'}</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}
