import { FileText } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { getSettings, SETTING_DEFAULTS } from '@/lib/settings';
import { Card, CardHeader, EmptyState, Notice } from '@/components/ui';
import { PublicPagesEditor } from './client';

export default async function AdminPages() {
  const u = await requireMember();
  if (!can(u, 'platform.configure')) return <EmptyState title="Not available">Editing these pages requires the “Configure platform” permission.</EmptyState>;
  const s = await getSettings();
  const placeholder = s.pages.privacyNotice.includes('[To be completed');
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl font-semibold text-ink">Public pages</h1>
      {placeholder && <Notice tone="warning" title="The privacy notice still contains placeholders">Complete the data controller and contact details before inviting members. The wording is a starting point only; it should be reviewed by the organisation responsible for the platform. Technical safeguards alone do not make a deployment GDPR-compliant.</Notice>}
      <Card>
        <CardHeader icon={<FileText className="text-primary" />} title="Texts shown to members, guests and visitors" subtitle="Each save is recorded in Change history and can be restored." />
        <div className="px-5 pb-5"><PublicPagesEditor pages={s.pages} defaults={SETTING_DEFAULTS.pages} /></div>
      </Card>
    </div>
  );
}
