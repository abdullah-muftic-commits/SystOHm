'use server';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run } from '@/lib/action';

/** Marks notifications read/unread. RLS restricts updates to the caller's own notifications. */
export async function setNotificationsRead(ids: string[] | 'all', read = true, types?: string[]) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      if (ids === 'all') {
        await tx`update notifications set read_at = now() where user_id = ${u.id} and read_at is null and (${types ?? null}::text[] is null or type = any(${types ?? null}::text[]))`;
        if (!types || types.includes('mention')) await tx`update mentions set read_at = now() where mentioned_user_id = ${u.id} and read_at is null`;
      } else if (ids.length) {
        await tx`update notifications set read_at = ${read ? tx`now()` : null} where user_id = ${u.id} and id = any(${ids}::uuid[])`;
      }
    });
  });
}
