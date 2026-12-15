import { sys } from '@/lib/db';
import { sha256 } from '@/lib/crypto';
import { getSettings } from '@/lib/settings';
import { InviteForm } from './form';
export const metadata = { title: 'Accept invitation' };
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [inv] = await sys<{ email: string; fullName: string | null; inviter: string | null; group: string | null; isGuest: boolean; message: string | null; expiresAt: Date }[]>`
    select i.email::text, i.full_name, p.full_name as inviter, g.name as group, i.is_guest, i.message, i.expires_at
      from invitations i left join profiles p on p.user_id = i.invited_by left join groups g on g.id = i.group_id
     where i.token_hash = ${sha256(token)} and i.status = 'pending' and i.expires_at > now()`;
  const s = await getSettings();
  if (!inv) return (
    <div>
      <h1 className="font-display text-3xl font-semibold">Invitation not valid</h1>
      <p className="mt-3 text-sm text-muted">This invitation link is invalid, has expired or has already been used. Ask the person who invited you to send a new one.</p>
    </div>
  );
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">{inv.isGuest ? 'Guest invitation' : 'Invitation'}</p>
      <h1 className="mt-2 font-display text-3xl font-semibold">Join {s.branding.platformName}</h1>
      <p className="mt-2 text-sm text-ink-2 leading-relaxed">
        {inv.inviter ?? 'The Action administrators'} invited <strong>{inv.email}</strong>{inv.group ? <> to join <strong>{inv.group}</strong></> : null}.
        {inv.isGuest && ' As a guest you will only see the resources explicitly shared with you.'}
      </p>
      {inv.message && <blockquote className="mt-4 rounded-xl border-l-4 border-accent bg-surface px-4 py-3 text-sm italic text-ink-2">{inv.message}</blockquote>}
      <InviteForm token={token} defaultName={inv.fullName ?? ''} />
    </div>
  );
}
