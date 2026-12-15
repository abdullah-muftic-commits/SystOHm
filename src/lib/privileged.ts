import 'server-only';
import { sys, type Tx } from './db';

/**
 * Runs `fn` on the privileged connection with the acting user recorded, so audit entries and triggers attribute the change.
 * Callers MUST have performed an explicit permission check first; this bypasses row-level security.
 */
export function asActor<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return sys.begin(async (t) => {
    const tx = t as unknown as Tx;
    await tx`select set_config('app.user_id', ${userId}, true)`;
    return fn(tx);
  }) as Promise<T>;
}
