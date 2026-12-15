import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { sys } from '@/lib/db';
import { LoginForms, DemoAccounts } from './forms';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  if (await getCurrentUser()) redirect('/');
  const sp = await searchParams;
  const s = await getSettings();
  const demo = process.env.DEMO_MODE === 'true'
    ? await sys<{ id: string; name: string; role: string }[]>`
        select u.id, trim(coalesce(p.academic_title || ' ', '') || p.full_name) as name, coalesce(p.responsibilities, 'Working Group member') as role
          from users u join profiles p on p.user_id = u.id where u.is_demo and u.status = 'active' order by u.created_at`
    : [];
  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">Welcome back</h1>
      <p className="mt-2 text-sm text-muted">Sign in to {s.branding.platformName}. Membership is by invitation.</p>
      {sp.error && <p className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{sp.error === 'link' ? 'That sign-in link is invalid or has expired. Request a new one below.' : 'Please sign in again.'}</p>}
      <LoginForms next={sp.next ?? '/'} />
      {demo.length > 0 && <DemoAccounts accounts={demo} />}
      <p className="mt-8 text-xs text-muted leading-relaxed">
        By signing in you agree to the <Link href="/privacy" className="underline">privacy notice</Link>. Not a member yet? Ask your Working Group leader or the Action administrators for an invitation.
      </p>
    </div>
  );
}
