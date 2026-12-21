import { Bot } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { PageHeader } from '@/components/ui';
import { CLASSES, PROVIDERS, aiStatus, classificationCeiling, type AiSettings } from '@/lib/assistant';
import { AssistantClient } from './client';
import { IconAssistant } from '@/components/icons/nav-icons';

export const metadata = { title: 'Assistant' };

export default async function AssistantPage() {
  const u = await requireMember();
  const ai = (await getSettings()).ai as AiSettings;
  const status = aiStatus(ai, can(u, 'ai.use'));
  const channels = await asUser(u.id, (tx) => tx<{ id: string; title: string; group: string | null }[]>`
    select r.id, r.title, g.code as group from channels c join resources r on r.id = c.resource_id left join groups g on g.id = r.owner_group_id
     where r.deleted_at is null and c.channel_type not in ('dm','group_dm') order by g.sort_order nulls first, r.title`);
  const p = PROVIDERS[ai.provider as keyof typeof PROVIDERS];
  const providerNote = status.ok
    ? `${p.external ? 'External model' : 'Self-hosted model'}${ai.model ? ` (${ai.model})` : ''}. Items classified above “${CLASSES[classificationCeiling(ai)]}” and private conversations are never sent to it. Each request is recorded in the audit log.`
    : 'No content leaves the platform.';
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader eyebrow="Optional" icon={<IconAssistant />} title="Assistant"
        subtitle="Find what the Action already knows, and draft summaries of long discussions. Everything it writes is a draft with sources for you to check." />
      <AssistantClient enabled={status.ok} reason={status.ok ? null : status.reason} providerNote={providerNote} channels={channels} />
    </div>
  );
}
