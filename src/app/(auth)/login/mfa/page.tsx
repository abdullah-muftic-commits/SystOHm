import { redirect } from 'next/navigation';
import { readSession } from '@/lib/auth';
import { MfaForm } from './form';
export const metadata = { title: 'Two-step verification' };
export default async function MfaPage() {
  const s = await readSession();
  if (!s) redirect('/login');
  if (!s.mfaEnabled || s.mfaVerified) redirect('/');
  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">Two-step verification</h1>
      <p className="mt-2 text-sm text-muted">Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
      <MfaForm />
    </div>
  );
}
