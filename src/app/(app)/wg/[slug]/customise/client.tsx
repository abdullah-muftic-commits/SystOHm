'use client';
import { useState } from 'react';
import { Save, UserPlus, Trash, Check } from 'lucide-react';
import { ActionForm, ActionButton, Dialog, SubmitButton } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { Field, Input, Select, Textarea, Avatar, btn } from '@/components/ui';
import { saveWorkspace, addMembers, updateMember, removeMember } from './actions';
import { cn } from '@/lib/utils';

const SECTION_LABELS: [string, string, string][] = [
  ['announcements', 'Announcements', 'News from the leaders'], ['discussions', 'Discussions', 'Channels and threads'], ['documents', 'Documents', 'Collaborative writing'],
  ['repository', 'Repository', 'Files and references'], ['projects', 'Projects', 'Teams and their work'], ['tasks', 'Tasks', 'Who does what by when'],
  ['meetings', 'Meetings', 'Calendar, agendas, minutes'], ['deliverables', 'Deliverables', 'Work plan items'], ['decisions', 'Decisions', 'Decision register'],
  ['members', 'Members', 'Who is in the group'], ['activity', 'Activity', 'Recent changes'],
];
const SWATCHES = ['#D9482B', '#E5A220', '#23795A', '#148294', '#1F4E8C', '#5B4BA6', '#C93F7E', '#8A6A4F'];

export function WorkspaceForm({ groupId, v, admin }: { groupId: string; admin: boolean;
  v: { name: string; code: string; description: string | null; objectives: string | null; color: string; hidden: string[]; welcome: string | null; defaultVisibility: string } }) {
  const [color, setColor] = useState(v.color);
  const [shown, setShown] = useState(SECTION_LABELS.map(([k]) => k).filter((k) => !v.hidden.includes(k)));
  return (
    <ActionForm action={saveWorkspace.bind(null, groupId)} className="space-y-6">
      {admin && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[8rem_1fr]">
          <Field label="Code"><Input name="code" defaultValue={v.code} maxLength={12} required /></Field>
          <Field label="Name" hint="Only platform administrators can rename groups."><Input name="name" defaultValue={v.name} required /></Field>
        </div>
      )}
      <Field label="Short description" hint="One or two sentences shown at the top of the overview."><Textarea name="description" defaultValue={v.description ?? ''} className="min-h-16" /></Field>
      <Field label="Objectives"><Textarea name="objectives" defaultValue={v.objectives ?? ''} className="min-h-24" /></Field>
      <Field label="Welcome note for members (optional)" hint="Pinned on the overview — useful for onboarding, current priorities or how the group works."><Textarea name="welcome" defaultValue={v.welcome ?? ''} className="min-h-20" /></Field>
      <div>
        <div className="mb-2 text-sm font-medium text-ink">Group colour</div>
        <div className="flex flex-wrap items-center gap-2">
          {SWATCHES.map((c) => (
            <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Colour ${c}`} aria-pressed={color.toLowerCase() === c.toLowerCase()}
              className={cn('grid h-8 w-8 place-items-center rounded-full transition', color.toLowerCase() === c.toLowerCase() && 'ring-2 ring-offset-2 ring-offset-surface')} style={{ background: c, ['--tw-ring-color' as string]: c }}>
              {color.toLowerCase() === c.toLowerCase() && <Check className="h-4 w-4 text-white" />}
            </button>
          ))}
          <label className="ml-2 flex items-center gap-2 text-xs text-muted">Custom <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent" /></label>
          <input type="hidden" name="color" value={color} />
        </div>
      </div>
      <div>
        <div className="mb-1 text-sm font-medium text-ink">Sections</div>
        <p className="mb-3 text-xs text-muted">All groups share the same layout so members find their way everywhere. Hide sections your group does not use; content is kept and comes back when you show them again.</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {SECTION_LABELS.map(([k, l, d]) => {
            const on = shown.includes(k);
            return (
              <label key={k} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition', on ? 'border-line-strong bg-surface' : 'border-dashed border-line bg-surface-2/50 opacity-70')}>
                <input type="checkbox" name="sections" value={k} checked={on} onChange={() => setShown((s) => on ? s.filter((x) => x !== k) : [...s, k])} className="mt-0.5 accent-[var(--primary)]" />
                <span><span className="block text-sm font-medium text-ink">{l}</span><span className="text-xs text-muted">{d}</span></span>
              </label>
            );
          })}
        </div>
      </div>
      <Field label="Default visibility for new items" className="max-w-sm">
        <Select name="default_visibility" defaultValue={v.defaultVisibility}><option value="group">Group members</option><option value="action">Whole Action</option><option value="private">Private to the author</option></Select>
      </Field>
      <div className="flex justify-end border-t border-line pt-4"><SubmitButton><Save className="h-4 w-4" />Save workspace</SubmitButton></div>
    </ActionForm>
  );
}

export function AddMembers({ groupId, canLead }: { groupId: string; canLead: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Add members" description="People must already have an account. To bring in someone new, ask an administrator to send an invitation."
      trigger={<button className={btn('primary', 'sm')}><UserPlus className="h-4 w-4" />Add members</button>}>
      <ActionForm action={addMembers.bind(null, groupId)} onSuccess={() => setOpen(false)} className="space-y-3">
        <Field label="People"><PeoplePicker name="people" /></Field>
        <Field label="Role"><Select name="role" defaultValue="member"><option value="member">Member</option><option value="observer">Observer (read-only participation)</option>{canLead && <><option value="co_leader">Co-leader</option><option value="leader">Leader</option></>}</Select></Field>
        <Field label="Responsibilities (optional)"><Input name="responsibilities" placeholder="e.g. Coordinates the literature screening" /></Field>
        <div className="flex justify-end"><SubmitButton>Add</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

export function MemberRow({ groupId, m, canLead, self }: { groupId: string; canLead: boolean; self: boolean; m: { userId: string; name: string; role: string; responsibilities: string | null } }) {
  const lead = m.role === 'leader' || m.role === 'co_leader';
  const locked = lead && !canLead;
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <Avatar id={m.userId} name={m.name} size={32} />
      <span className="min-w-40 flex-1 font-medium text-ink">{m.name}{self && <span className="ml-1 text-xs font-normal text-muted">(you)</span>}</span>
      <ActionForm action={updateMember.bind(null, groupId, m.userId)} className="flex flex-wrap items-center gap-2" success="Saved">
        <Select name="role" defaultValue={m.role} disabled={locked} aria-label={`Role of ${m.name}`} className="w-36">
          {(canLead || lead) && <option value="leader">Leader</option>}{(canLead || lead) && <option value="co_leader">Co-leader</option>}<option value="member">Member</option><option value="observer">Observer</option>
        </Select>
        {locked && <input type="hidden" name="role" value={m.role} />}
        <Input name="responsibilities" defaultValue={m.responsibilities ?? ''} placeholder="Responsibilities" aria-label={`Responsibilities of ${m.name}`} className="h-9 w-56" />
        <SubmitButton size="sm" variant="secondary">Save</SubmitButton>
      </ActionForm>
      {!locked && !self && <ActionButton action={removeMember.bind(null, groupId, m.userId)} variant="danger-ghost" size="sm" confirm={`Remove ${m.name} from the group? They keep access to items shared with them individually.`} title="Remove from group"><Trash className="h-4 w-4" /></ActionButton>}
    </li>
  );
}
