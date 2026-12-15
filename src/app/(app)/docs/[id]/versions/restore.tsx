'use client';
import { ActionButton } from '@/components/ui-client';
import { restoreVersion } from '../../actions';

export function RestoreButton({ id, versionId, n }: { id: string; versionId: string; n: number }) {
  return <ActionButton action={() => restoreVersion(id, versionId)} variant="ghost" size="xs" className="!h-auto !p-0 text-accent hover:underline"
    confirm={`Restore version ${n}? The current text is saved as a version first, so you can undo this.`} redirectTo={`/docs/${id}`}>Restore</ActionButton>;
}
