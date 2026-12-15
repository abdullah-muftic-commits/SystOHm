'use client';
import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Settings2 } from 'lucide-react';
import { Menu, MenuItem, MenuLabel, MenuSeparator, ActionButton, useToast } from '@/components/ui-client';
import { btn } from '@/components/ui';
import { setDownloadAllowed, restoreFileVersion } from '@/app/(app)/repository/actions';
import { setStatus } from '@/app/(app)/resource-actions';

export function FileControls({ id, status, allowDownload, level }: { id: string; status: string; allowDownload: boolean; level: number }) {
  const [, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const go = (p: Promise<{ ok: boolean; error?: string; message?: string }>) => start(async () => { const r = await p; toast(r.ok ? 'success' : 'error', r.ok ? (r.message ?? 'Saved') : r.error!); router.refresh(); });
  return (
    <Menu trigger={<button className={btn('ghost', 'sm')}><Settings2 className="h-4 w-4" />Status</button>}>
      <MenuLabel>Lifecycle</MenuLabel>
      {(['working', 'submitted', 'approved', 'archived'] as const).map((s) => (
        <MenuItem key={s} onSelect={() => go(setStatus(id, s) as never)} disabled={s === status}>{({ working: 'Working version', submitted: 'Submitted', approved: 'Approved', archived: 'Archived' })[s]}{s === status ? ' ✓' : ''}</MenuItem>
      ))}
      {level >= 4 && <><MenuSeparator /><MenuItem onSelect={() => go(setDownloadAllowed(id, !allowDownload) as never)}>{allowDownload ? 'Restrict downloads to editors' : 'Allow everyone with access to download'}</MenuItem></>}
    </Menu>
  );
}

export function RestoreVersionButton({ id, versionId, n }: { id: string; versionId: string; n: number }) {
  return <ActionButton action={() => restoreFileVersion(id, versionId)} size="xs" variant="ghost" confirm={`Make version ${n} the current version again? A new version is created; nothing is lost.`}>Make current</ActionButton>;
}
