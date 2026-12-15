'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/ui-client';
import { Field, Input, Checkbox } from '@/components/ui';
import { acceptInvitation } from '../../actions';
export function InviteForm({ token, defaultName }: { token: string; defaultName: string }) {
  const [tz, setTz] = useState('Europe/Brussels');
  useEffect(() => { try { setTz(Intl.DateTimeFormat().resolvedOptions().timeZone); } catch {} }, []);
  return (
    <ActionForm action={acceptInvitation} className="mt-6 space-y-4" refresh={false}>
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="timezone" value={tz} />
      <Field label="Full name" htmlFor="full_name" required><Input id="full_name" name="full_name" defaultValue={defaultName} required autoComplete="name" /></Field>
      <Field label="Password (optional)" htmlFor="password" hint="At least 10 characters. You can also skip this and always sign in with an emailed link.">
        <Input id="password" name="password" type="password" autoComplete="new-password" />
      </Field>
      <Checkbox name="privacy" required label={<>I have read the <Link href="/privacy" target="_blank" className="underline">privacy notice</Link>.</>} />
      <p className="text-xs text-muted">Detected time zone: {tz}. You can change it later in your profile.</p>
      <SubmitButton className="w-full" size="lg">Create my account</SubmitButton>
    </ActionForm>
  );
}
