'use client';
import { Fragment, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash, Lock, Info, Save, Undo2 } from 'lucide-react';
import { ActionForm, ActionButton, Dialog, SubmitButton, Tip, useToast } from '@/components/ui-client';
import { Field, Input, Select, Textarea, Avatar, btn } from '@/components/ui';
import { saveRolePermissions, createRole, deleteRole, setCoordinatorAccess } from '../actions';
import { cn } from '@/lib/utils';

type Perm = { key: string; label: string; help: string; group?: string };
type Role = { id: string; key: string; name: string; description: string | null; isSystem: boolean; permissions: string[]; holders: number };

/** Visual permission matrix: rows are permissions, columns are roles. Changes are staged per role and saved together. */
export function PermissionMatrix({ roles, perms, editable }: { roles: Role[]; perms: Perm[]; editable: boolean }) {
  const initial = useMemo(() => Object.fromEntries(roles.map((r) => [r.id, new Set(r.permissions)])), [roles]);
  const [state, setState] = useState<Record<string, Set<string>>>(initial);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const dirty = roles.filter((r) => { const a = state[r.id], b = initial[r.id]; return a.size !== b.size || [...a].some((p) => !b.has(p)); });
  const toggle = (rid: string, p: string) => setState((s) => { const n = new Set(s[rid]); if (n.has(p)) n.delete(p); else n.add(p); return { ...s, [rid]: n }; });
  const groups = [...new Set(perms.map((p) => p.group ?? ''))];
  const save = () => start(async () => {
    for (const r of dirty) { const res = await saveRolePermissions(r.id, [...state[r.id]]); if (!res.ok) { toast('error', `${r.name}: ${res.error}`); return; } }
    toast('success', `Saved ${dirty.length} role${dirty.length === 1 ? '' : 's'}`); router.refresh();
  });
  return (
    <div>
      {roles.length > 6 && <p className="mb-1.5 text-right text-xs text-muted">{roles.length} roles — scroll sideways to see them all →</p>}
      <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-soft">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line">
              <th className="sticky left-0 z-10 min-w-64 bg-surface px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">Permission</th>
              {roles.map((r) => (
                <th key={r.id} className={cn('min-w-24 px-2 py-3 text-center align-bottom', dirty.includes(r) && 'bg-ochre-soft/60')}>
                  <div className="text-xs font-semibold text-ink [writing-mode:vertical-rl] rotate-180 mx-auto max-h-40">{r.name}</div>
                  <div className="mt-1 text-[10px] font-normal text-muted">{r.holders} {r.holders === 1 ? 'person' : 'people'}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g}>
                {g && <tr className="bg-surface-2/60"><td colSpan={roles.length + 1} className="sticky left-0 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{g}</td></tr>}
                {perms.filter((p) => (p.group ?? '') === g).map((p) => (
                  <tr key={p.key} className="group border-b border-line/60 last:border-0 hover:bg-accent-soft/20">
                    <td className="sticky left-0 z-10 bg-surface px-4 py-2 group-hover:bg-[color-mix(in_oklab,var(--accent-soft)_20%,var(--surface))]">
                      <div className="flex items-center gap-1.5 text-ink">{p.label}{p.help && <Tip content={p.help}><Info className="h-3.5 w-3.5 text-muted" /></Tip>}</div>
                      <code className="text-[10px] text-muted">{p.key}</code>
                    </td>
                    {roles.map((r) => {
                      const on = state[r.id].has(p.key);
                      const changed = on !== initial[r.id].has(p.key);
                      return (
                        <td key={r.id} className={cn('px-2 py-2 text-center', dirty.includes(r) && 'bg-ochre-soft/30')}>
                          <button type="button" role="checkbox" aria-checked={on} aria-label={`${r.name}: ${p.label}`} disabled={!editable} onClick={() => toggle(r.id, p.key)}
                            className={cn('mx-auto grid h-6 w-6 place-items-center rounded-md border transition-all duration-150 disabled:cursor-not-allowed',
                              on ? 'border-primary bg-primary text-primary-fg shadow-sm' : 'border-line-strong bg-surface hover:border-primary/60',
                              changed && 'ring-2 ring-ochre ring-offset-1 ring-offset-surface')}>
                            {on && <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 animate-pop" aria-hidden><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {editable && (
        <div className={cn('sticky bottom-4 z-20 mt-4 flex items-center gap-3 rounded-2xl border border-ochre/40 bg-surface/95 px-4 py-3 shadow-lift backdrop-blur transition-all duration-300', dirty.length ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-4 opacity-0')}>
          <span className="text-sm text-ink">Unsaved changes in <strong>{dirty.map((r) => r.name).join(', ')}</strong>. Changes take effect for everyone holding these roles.</span>
          <button className={btn('ghost', 'sm', 'ml-auto')} onClick={() => setState(initial)}><Undo2 className="h-3.5 w-3.5" />Discard</button>
          <button className={btn('primary', 'sm')} onClick={save} disabled={pending}><Save className="h-3.5 w-3.5" />{pending ? 'Saving…' : 'Save changes'}</button>
        </div>
      )}
    </div>
  );
}

export function NewRoleButton() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="New role" description="Create the role, then tick its permissions in the matrix."
      trigger={<button className={btn('secondary')}><Plus className="h-4 w-4" />New role</button>}>
      <ActionForm action={createRole} onSuccess={() => setOpen(false)} className="space-y-3">
        <Field label="Name" required><Input name="name" required maxLength={80} placeholder="e.g. Training School organiser" /></Field>
        <Field label="Description"><Textarea name="description" className="min-h-16" /></Field>
        <Field label="Applies to" hint="Group roles are granted within one Working Group."><Select name="scope" defaultValue="action"><option value="action">The whole platform</option><option value="group">One Working Group at a time</option></Select></Field>
        <div className="flex justify-end"><SubmitButton>Create role</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

export function RoleCards({ roles, editable }: { roles: Role[]; editable: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {roles.map((r) => (
        <div key={r.id} className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center gap-2"><span className="font-medium text-ink">{r.name}</span>{r.isSystem && <Tip content="Built-in role: it can be edited but not deleted."><Lock className="h-3.5 w-3.5 text-muted" /></Tip>}
            {editable && !r.isSystem && <span className="ml-auto"><ActionButton action={deleteRole.bind(null, r.id)} variant="ghost" size="xs" confirm={`Delete the role “${r.name}”?`} title="Delete role"><Trash className="h-3.5 w-3.5" /></ActionButton></span>}</div>
          {r.description && <p className="mt-1 text-xs text-muted">{r.description}</p>}
          <p className="mt-2 text-[11px] text-muted">{r.permissions.length} permission{r.permissions.length === 1 ? '' : 's'} · held by {r.holders}</p>
        </div>
      ))}
    </div>
  );
}

type Coord = { id: string; name: string; roleName: string; access: Record<string, { level: 'read' | 'full'; internal: boolean }> };
export function CoordinatorMatrix({ people, groups }: { people: Coord[]; groups: { id: string; code: string; color: string }[] }) {
  const [, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const set = (uid: string, gid: string, level: 'none' | 'read' | 'full', internal: boolean) => start(async () => {
    const r = await setCoordinatorAccess(uid, gid, level, internal); if (!r.ok) toast('error', r.error); else { toast('success', r.message ?? 'Saved'); router.refresh(); }
  });
  if (!people.length) return <p className="rounded-xl border border-dashed border-line p-5 text-sm text-muted">Nobody holds a coordinator role yet. Give someone the “Action-wide Coordinator” role under People &amp; invitations first.</p>;
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-line text-xs text-muted"><th className="px-4 py-2.5 text-left font-medium">Coordinator</th>{groups.map((g) => <th key={g.id} className="px-3 py-2.5 font-medium"><span className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white" style={{ background: g.color }}>{g.code}</span></th>)}</tr></thead>
        <tbody className="divide-y divide-line">{people.map((p) => (
          <tr key={p.id}>
            <td className="min-w-56 px-4 py-3"><div className="flex items-center gap-2"><Avatar id={p.id} name={p.name} size={26} /><span><span className="block font-medium text-ink">{p.name}</span><span className="text-xs text-muted">{p.roleName}</span></span></div></td>
            {groups.map((g) => {
              const a = p.access[g.id];
              return (
                <td key={g.id} className="px-3 py-3 text-center">
                  <select aria-label={`${p.name} access to ${g.code}`} value={a?.level ?? 'none'} onChange={(e) => set(p.id, g.id, e.target.value as 'none' | 'read' | 'full', a?.internal ?? false)}
                    className={cn('rounded-lg border px-2 py-1 text-xs', a?.level === 'full' ? 'border-success/40 bg-success-soft text-success' : a?.level === 'read' ? 'border-info/40 bg-info-soft text-info' : 'border-line bg-surface text-muted')}>
                    <option value="none">No access</option><option value="read">Read-only</option><option value="full">Full</option>
                  </select>
                  {a && <label className="mt-1 flex items-center justify-center gap-1 text-[10px] text-muted"><input type="checkbox" checked={a.internal} onChange={(e) => set(p.id, g.id, a.level, e.target.checked)} className="accent-[var(--primary)]" />internal areas</label>}
                </td>
              );
            })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
