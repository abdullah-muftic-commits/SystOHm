'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run, str, optStr, list, UserError } from '@/lib/action';
import { audit } from '@/lib/events';
import { CREDIT_ROLES } from '@/lib/labels';
import { CATEGORY_KEYS } from '@/lib/contributions';

const Entry = z.object({
  category: z.enum(CATEGORY_KEYS as [string, ...string[]]),
  title: z.string().min(1, 'is required').max(300),
  description: z.string().max(4000).nullable(),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date'),
  groupId: z.string().uuid().nullable(),
  resourceId: z.string().uuid().nullable(),
  link: z.string().url().regex(/^https?:\/\//, 'must start with http:// or https://').max(1000).nullable(),
  creditRoles: z.array(z.string()).transform((a) => a.filter((r) => CREDIT_ROLES.includes(r))),
  shared: z.boolean(),
});

function parse(fd: FormData) {
  return Entry.parse({
    category: str(fd, 'category'), title: str(fd, 'title'), description: optStr(fd, 'description'), occurredOn: str(fd, 'occurred_on'),
    groupId: optStr(fd, 'group_id'), resourceId: optStr(fd, 'resource_id'), link: optStr(fd, 'link'), creditRoles: list(fd, 'credit_roles'), shared: fd.get('shared') === 'on',
  });
}

/** Members record their own contributions; RLS allows writing only rows that belong to the caller. */
export async function saveEntry(id: string | null, fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const v = parse(fd);
    if (v.groupId && !u.groups.some((g) => g.groupId === v.groupId)) throw new UserError('Choose one of your own groups.');
    await asUser(u.id, async (tx) => {
      if (id) {
        const [r] = await tx`update contribution_entries set category = ${v.category}, title = ${v.title}, description = ${v.description}, occurred_on = ${v.occurredOn},
          group_id = ${v.groupId}, resource_id = ${v.resourceId}, link = ${v.link}, credit_roles = ${v.creditRoles}, shared = ${v.shared}, updated_at = now()
          where id = ${id} and user_id = ${u.id} returning id`;
        if (!r) throw new UserError('This entry no longer exists.');
      } else {
        await tx`insert into contribution_entries(user_id, category, title, description, occurred_on, group_id, resource_id, link, credit_roles, shared)
          values (${u.id}, ${v.category}, ${v.title}, ${v.description}, ${v.occurredOn}, ${v.groupId}, ${v.resourceId}, ${v.link}, ${v.creditRoles}, ${v.shared})`;
      }
      await audit(tx, id ? 'contribution.entry_updated' : 'contribution.entry_added', { new: { category: v.category, title: v.title, shared: v.shared } });
    });
    revalidatePath('/contributions');
  }, id ? 'Entry updated' : 'Contribution recorded');
}

export async function deleteEntry(id: string) {
  return run(async () => {
    const u = await requireMember();
    await asUser(u.id, async (tx) => {
      const [r] = await tx<{ title: string }[]>`delete from contribution_entries where id = ${id} and user_id = ${u.id} returning title`;
      if (!r) throw new UserError('This entry no longer exists.');
      await audit(tx, 'contribution.entry_deleted', { old: { title: r.title } });
    });
    revalidatePath('/contributions');
  }, 'Entry removed');
}

export async function setEntryShared(id: string, shared: boolean) {
  return run(async () => {
    const u = await requireMember();
    await asUser(u.id, (tx) => tx`update contribution_entries set shared = ${shared}, updated_at = now() where id = ${id} and user_id = ${u.id}`);
    revalidatePath('/contributions');
  }, shared ? 'Visible to colleagues' : 'Only visible to you');
}
