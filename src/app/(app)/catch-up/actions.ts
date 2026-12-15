'use server';
import { requireUser } from '@/lib/auth';
import { sys } from '@/lib/db';
import { run } from '@/lib/action';

/** Moves the user's own catch-up marker to now. Only the caller's own row is touched. */
export async function markCaughtUp() {
  return run(async () => {
    const u = await requireUser();
    await sys`update users set catch_up_from = now() where id = ${u.id}`;
  }, 'Marked as caught up');
}
