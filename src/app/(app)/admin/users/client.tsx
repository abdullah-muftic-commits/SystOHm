'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { UserPlus, Upload, KeyRound, CalendarClock, FileSpreadsheet, CheckCircle2, AlertCircle } from 'lucide-react';
import { ActionForm, Dialog, SubmitButton, useToast } from '@/components/ui-client';
import { Field, Input, Select, Textarea, btn } from '@/components/ui';
import { inviteUser, inviteCsv, setUserRoles, setGuestExpiry } from '../actions';
import { cn } from '@/lib/utils';

type Group = { id: string; code: string; name: string };
type Role = { key: string; name: string; description: string | null };

function GuestFields({ guest, setGuest }: { guest: boolean; setGuest: (v: boolean) => void }) {
  const in30 = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  return (
    <div className={cn('rounded-xl border p-3 transition', guest ? 'border-ochre/40 bg-ochre-soft/40' : 'border-line')}>
      <label className="flex items-start gap-2.5 text-sm"><input type="checkbox" name="guest" checked={guest} onChange={(e) => setGuest(e.target.checked)} className="mt-0.5 accent-[var(--ochre)]" />
        <span><span className="font-medium text-ink">External guest</span><span className="block text-xs text-muted">Guests see only items explicitly shared with them, and their access ends on the expiry date.</span></span></label>
      {guest && <div className="mt-3 max-w-xs"><Field label="Access expires on" required><Input type="date" name="guest_expires" defaultValue={in30} min={new Date().toISOString().slice(0, 10)} required /></Field></div>}
    </div>
  );
}

export function InviteDialog({ groups, roles, canRoles, canLead }: { groups: Group[]; roles: Role[]; canRoles: boolean; canLead: boolean }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'one' | 'csv'>('one');
  const [guest, setGuest] = useState(false);
  const [csv, setCsv] = useState('');
  const [result, setResult] = useState<{ sent: number; skipped: { email: string; reason?: string }[] } | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setResult(null); }} wide title="Invite people" description="Invitations are sent by email and expire after 14 days. Nobody can join without one."
      trigger={<button className={btn('primary')}><UserPlus className="h-4 w-4" />Invite</button>}>
      <div className="mb-4 inline-flex rounded-lg border border-line bg-surface-2 p-0.5 text-sm">
        {(['one', 'csv'] as const).map((m) => <button key={m} type="button" onClick={() => setMode(m)} className={cn('rounded-md px-3 py-1 transition', mode === m ? 'bg-surface font-medium text-ink shadow-sm' : 'text-muted')}>{m === 'one' ? 'One person' : 'Several (CSV)'}</button>)}
      </div>
      {mode === 'one' ? (
        <ActionForm action={inviteUser} onSuccess={() => setOpen(false)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Email" required><Input type="email" name="email" required autoFocus placeholder="name@institution.eu" /></Field>
            <Field label="Full name"><Input name="full_name" placeholder="Optional — they can add it themselves" /></Field>
          </div>
          {!guest && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Working Group"><Select name="group_id" defaultValue=""><option value="">None yet</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}</Select></Field>
              <Field label="Role in the group"><Select name="group_role" defaultValue="member"><option value="member">Member</option><option value="observer">Observer</option>{canLead && <><option value="co_leader">Co-leader</option><option value="leader">Leader</option></>}</Select></Field>
            </div>
          )}
          {canRoles && !guest && (
            <fieldset><legend className="mb-1.5 text-sm font-medium text-ink">Platform roles (optional)</legend>
              <div className="flex flex-wrap gap-1.5">{roles.map((r) => <label key={r.key} title={r.description ?? ''} className="cursor-pointer rounded-full border border-line px-2.5 py-1 text-xs has-[:checked]:border-primary/50 has-[:checked]:bg-primary/10 has-[:checked]:text-primary"><input type="checkbox" name="roles" value={r.key} className="sr-only" />{r.name}</label>)}</div>
            </fieldset>
          )}
          <GuestFields guest={guest} setGuest={setGuest} />
          <Field label="Personal message (optional)"><Textarea name="message" className="min-h-16" maxLength={2000} /></Field>
          <div className="flex justify-end"><SubmitButton>Send invitation</SubmitButton></div>
        </ActionForm>
      ) : result ? (
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" />{result.sent} invitation{result.sent === 1 ? '' : 's'} sent.</p>
          {result.skipped.length > 0 && <div className="rounded-xl border border-ochre/40 bg-ochre-soft/40 p-3 text-sm"><p className="mb-1 flex items-center gap-2 font-medium text-ink"><AlertCircle className="h-4 w-4 text-ochre" />{result.skipped.length} skipped</p>
            <ul className="max-h-48 space-y-0.5 overflow-y-auto text-xs text-ink-2">{result.skipped.map((s, i) => <li key={i}><span className="font-mono">{s.email || '(empty)'}</span> — {s.reason}</li>)}</ul></div>}
          <div className="flex justify-end gap-2"><button className={btn('secondary')} onClick={() => { setResult(null); setCsv(''); }}>Invite more</button><button className={btn('primary')} onClick={() => setOpen(false)}>Done</button></div>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const r = await inviteCsv(fd);
            if (!r.ok) return toast('error', r.error);
            setResult(r.data as { sent: number; skipped: { email: string; reason?: string }[] });
            router.refresh();
          });
        }}>
          <p className="text-sm text-muted">One person per line: <code className="rounded bg-surface-2 px-1">email, full name, group code, role</code>. Only the email is required; role is <em>member</em> or <em>observer</em>{canLead ? ', co-leader or leader' : ''}.</p>
          <Textarea name="csv" value={csv} onChange={(e) => setCsv(e.target.value)} className="min-h-40 font-mono text-xs" placeholder={'ana@uni.example, Ana Silva, WG1, member\nbo@inst.example, Bo Lind, WG3'} required />
          <label className={btn('secondary', 'sm', 'cursor-pointer')}><Upload className="h-3.5 w-3.5" />Load a .csv file
            <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} /></label>
          <GuestFields guest={guest} setGuest={setGuest} />
          <Field label="Message for everyone (optional)"><Textarea name="message" className="min-h-14" maxLength={2000} /></Field>
          <div className="flex items-center justify-between"><span className="flex items-center gap-1.5 text-xs text-muted"><FileSpreadsheet className="h-3.5 w-3.5" />{csv.split('\n').filter((l) => l.trim()).length} line(s)</span>
            <button className={btn('primary')} disabled={pending}>{pending ? 'Sending…' : 'Send invitations'}</button></div>
        </form>
      )}
    </Dialog>
  );
}

export function RolesDialog({ userId, name, roles, current, assignable }: { userId: string; name: string; roles: Role[]; current: string[]; assignable: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={`Roles of ${name}`} description="Platform-wide roles. Group roles (leader, member…) are set in each group's member list."
      trigger={<button className={btn('ghost', 'xs')} title="Change roles" aria-label={`Change roles of ${name}`}><KeyRound className="h-3.5 w-3.5" /></button>}>
      <ActionForm action={setUserRoles.bind(null, userId)} onSuccess={() => setOpen(false)} className="space-y-3">
        <ul className="space-y-1.5">{roles.map((r) => {
          const ok = assignable.includes(r.key);
          return (
            <li key={r.key}><label className={cn('flex items-start gap-3 rounded-xl border border-line p-3 transition has-[:checked]:border-primary/40 has-[:checked]:bg-primary/5', !ok && 'opacity-50')}>
              {/* Roles the editor may not change are submitted unchanged. */}
              {!ok && current.includes(r.key) && <input type="hidden" name="roles" value={r.key} />}
              <input type="checkbox" name="roles" value={r.key} defaultChecked={current.includes(r.key)} disabled={!ok} className="mt-0.5 accent-[var(--primary)]" />
              <span><span className="text-sm font-medium text-ink">{r.name}</span>{r.description && <span className="block text-xs text-muted">{r.description}</span>}</span>
            </label></li>
          );
        })}</ul>
        <div className="flex justify-end"><SubmitButton>Save roles</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

export function GuestExpiryDialog({ userId, name, current }: { userId: string; name: string; current: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={`Guest access of ${name}`} description="Changing the date also changes the expiry of every item shared with this guest."
      trigger={<button className={btn('ghost', 'xs')} title="Change guest expiry" aria-label="Change guest expiry"><CalendarClock className="h-3.5 w-3.5" /></button>}>
      <ActionForm action={setGuestExpiry.bind(null, userId)} onSuccess={() => setOpen(false)} className="space-y-3">
        <Field label="Access ends on"><Input type="date" name="expires" defaultValue={current?.slice(0, 10)} required /></Field>
        <div className="flex justify-end"><SubmitButton>Save</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}
