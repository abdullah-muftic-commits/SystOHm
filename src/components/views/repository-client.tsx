'use client';
import { useState } from 'react';
import { FolderPlus, RotateCcw } from 'lucide-react';
import { Dialog, ActionForm, SubmitButton, ActionButton } from '@/components/ui-client';
import { Field, Input, Textarea, btn } from '@/components/ui';
import { createFolder } from '@/app/(app)/repository/actions';
import { restoreFromTrash } from '@/app/(app)/resource-actions';

export function NewFolder({ groupId, parentId }: { groupId: string | null; parentId: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="New folder" description={parentId ? 'The folder is created inside the current folder and inherits its access.' : undefined}
      trigger={<button className={btn('secondary', 'sm')}><FolderPlus className="h-4 w-4" />Folder</button>}>
      <ActionForm action={createFolder} onSuccess={() => setOpen(false)} className="space-y-3">
        {groupId && <input type="hidden" name="group_id" value={groupId} />}
        {parentId && <input type="hidden" name="parent_id" value={parentId} />}
        <Field label="Name" required><Input name="title" required autoFocus /></Field>
        <Field label="Description (optional)"><Textarea name="description" className="min-h-16" /></Field>
        <div className="flex justify-end"><SubmitButton>Create folder</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

export function RestoreItem({ id }: { id: string }) {
  return <ActionButton action={() => restoreFromTrash(id)} size="xs"><RotateCcw className="h-3.5 w-3.5" />Restore</ActionButton>;
}
