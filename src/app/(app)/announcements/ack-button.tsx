'use client';
import { ActionButton } from '@/components/ui-client';
import { acknowledgeAnnouncement } from './actions';
export function AckButton({ id }: { id: string }) {
  return <ActionButton action={() => acknowledgeAnnouncement(id)} variant="primary" size="xs" success="Thanks — acknowledged">Acknowledge</ActionButton>;
}
