'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ActionForm, SubmitButton, useToast } from '@/components/ui-client';
import { Button, Input, Field, Badge } from '@/components/ui';
import { startMfa, confirmMfa, disableMfa } from './actions';

export function MfaSetup({ enabled }: { enabled: boolean }) {
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  if (codes) return (
    <div className="animate-fade-in">
      <p className="text-sm text-ink-2">Save these one-time recovery codes somewhere safe. Each can be used once if you lose your phone.</p>
      <pre className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-4 font-mono text-sm">{codes.map((c) => <span key={c}>{c}</span>)}</pre>
      <Button className="mt-3" onClick={() => { setCodes(null); router.refresh(); }}>I have saved them</Button>
    </div>
  );
  if (enabled) return (
    <div>
      <Badge tone="success">On</Badge>
      <ActionForm action={disableMfa} className="mt-4 flex items-end gap-2">
        <Field label="Confirm with your password to turn off"><Input type="password" name="password" /></Field>
        <SubmitButton variant="danger-ghost" size="md">Turn off</SubmitButton>
      </ActionForm>
    </div>
  );
  if (!setup) return <Button variant="primary" disabled={pending} onClick={() => start(async () => { const r = await startMfa(); if (r.ok) setSetup(r.data as never); else toast('error', r.error); })}>Set up two-step verification</Button>;
  return (
    <div className="flex flex-col gap-5 sm:flex-row animate-fade-in">
      <img src={setup.qr} alt="QR code for your authenticator app" className="h-44 w-44 rounded-xl border border-line bg-white p-2" />
      <div className="flex-1 space-y-3 text-sm">
        <p>1. Scan the code with an authenticator app (e.g. Aegis, FreeOTP, Google Authenticator, Microsoft Authenticator).</p>
        <p className="text-xs text-muted">Or enter this key manually: <code className="break-all">{setup.secret}</code></p>
        <p>2. Enter the 6-digit code it shows:</p>
        <ActionForm action={confirmMfa} onSuccess={(r) => setCodes((r.data as { codes: string[] }).codes)} refresh={false} className="flex gap-2">
          <Input name="code" inputMode="numeric" placeholder="123456" className="max-w-40" aria-label="Code" />
          <SubmitButton>Turn on</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}
