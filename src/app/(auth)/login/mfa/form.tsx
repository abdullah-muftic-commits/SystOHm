'use client';
import { ActionForm, SubmitButton } from '@/components/ui-client';
import { Input } from '@/components/ui';
import { verifyMfa, signOut } from '../../actions';
export function MfaForm() {
  return (
    <>
      <ActionForm action={verifyMfa} className="mt-6 space-y-4" refresh={false}>
        <Input name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus required placeholder="123 456" className="h-12 text-center text-xl tracking-[0.3em]" aria-label="Verification code" />
        <SubmitButton className="w-full" size="lg">Verify</SubmitButton>
      </ActionForm>
      <form action={signOut}><button className="mt-4 text-sm text-muted underline">Use a different account</button></form>
    </>
  );
}
