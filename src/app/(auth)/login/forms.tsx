'use client';
import { useState } from 'react';
import { Mail, KeyRound, ArrowRight, FlaskConical } from 'lucide-react';
import { ActionForm, SubmitButton } from '@/components/ui-client';
import { Field, Input, btn } from '@/components/ui';
import { signIn, requestMagicLink, demoSwitch } from '../actions';

export function LoginForms({ next }: { next: string }) {
  const [mode, setMode] = useState<'password' | 'link'>('password');
  return (
    <div className="mt-7">
      <div className="mb-5 grid grid-cols-2 rounded-xl bg-surface-2 p-1 text-sm" role="tablist">
        {(['password', 'link'] as const).map((m) => (
          <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 transition ${mode === m ? 'bg-surface font-medium text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>
            {m === 'password' ? <KeyRound className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
            {m === 'password' ? 'Password' : 'Email link'}
          </button>
        ))}
      </div>
      {mode === 'password' ? (
        <ActionForm action={signIn} className="space-y-4" refresh={false}>
          <input type="hidden" name="next" value={next} />
          <Field label="Email address" htmlFor="email"><Input id="email" name="email" type="email" autoComplete="email" required placeholder="name@institution.eu" /></Field>
          <Field label="Password" htmlFor="password"><Input id="password" name="password" type="password" autoComplete="current-password" required /></Field>
          <SubmitButton className="w-full" size="lg">Sign in <ArrowRight className="h-4 w-4" /></SubmitButton>
        </ActionForm>
      ) : (
        <ActionForm action={requestMagicLink} className="space-y-4" refresh={false}>
          <Field label="Email address" htmlFor="email2" hint="We will email you a one-time sign-in link, valid for 15 minutes. No password needed.">
            <Input id="email2" name="email" type="email" autoComplete="email" required placeholder="name@institution.eu" />
          </Field>
          <SubmitButton className="w-full" size="lg">Email me a sign-in link</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

export function DemoAccounts({ accounts }: { accounts: { id: string; name: string; role: string }[] }) {
  return (
    <div className="mt-8 rounded-2xl border border-dashed border-ochre/50 bg-ochre-soft/40 p-4">
      <p className="flex items-center gap-2 text-sm font-medium text-ochre"><FlaskConical className="h-4 w-4" /> Demonstration environment</p>
      <p className="mt-1 text-xs text-ink-2">All people and content are fictional. Choose an account to explore a role (password for all: <code>systohm-demo-2026</code>).</p>
      <div className="mt-3 max-h-64 space-y-1 overflow-y-auto pr-1">
        {accounts.map((a) => (
          <ActionForm key={a.id} action={demoSwitch} refresh={false}>
            <input type="hidden" name="user_id" value={a.id} />
            <button type="submit" className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-surface/80">
              <span className="font-medium text-ink">{a.name}</span>
              <span className="truncate text-xs text-muted">{a.role}</span>
            </button>
          </ActionForm>
        ))}
      </div>
    </div>
  );
}
