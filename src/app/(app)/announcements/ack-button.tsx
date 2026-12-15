'use client';
import { Check } from 'lucide-react';
import { ActionButton } from '@/components/ui-client';
import { acknowledgeAnnouncement } from './actions';
export function AckButton({ id }: { id: string }) {
  return <ActionButton action={() => acknowledgeAnnouncement(id)} variant="primary" size="xs" success="Thanks — acknowledged"><Check className="h-3.5 w-3.5" />Acknowledge</ActionButton>;
}
