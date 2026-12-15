import { sys, type Tx } from '@/lib/db';

/** Looks up a seeded demo account. Tests run against the demo data created by `npm run db:seed`. */
export async function userId(email: string) {
  const [u] = await sys<{ id: string }[]>`select id from users where email = ${email}`;
  if (!u) throw new Error(`Demo account ${email} not found — run npm run db:seed first`);
  return u.id;
}
export const demo = (name: string) => `${name}@demo.systohm.example`;

export async function resourceId(title: string) {
  const [r] = await sys<{ id: string }[]>`select id from resources where title = ${title} and deleted_at is null`;
  if (!r) throw new Error(`Seed resource “${title}” not found`);
  return r.id;
}

class Rollback extends Error {}
/** Runs `fn` in a transaction that is always rolled back, so tests never change the database. */
export async function inRollback(fn: (tx: Tx) => Promise<void>) {
  try { await sys.begin(async (tx) => { await fn(tx as Tx); throw new Rollback(); }); }
  catch (e) { if (!(e instanceof Rollback)) throw e; }
}
/** Within a rolled-back transaction, runs `fn` as the restricted application role for `uid` (row-level security applies). */
export async function as<T>(tx: Tx, uid: string, fn: () => Promise<T>): Promise<T> {
  await tx`savepoint as_user`;
  await tx`select set_config('app.user_id', ${uid}, true)`;
  await tx`set local role systohm_app`;
  try { return await fn(); }
  finally { await tx`rollback to savepoint as_user`; await tx`reset role`; }
}
export async function level(tx: Tx, resource: string, uid: string) {
  const [r] = await tx<{ n: number }[]>`select app.level_for(${resource}, ${uid}) as n`;
  return r.n;
}
