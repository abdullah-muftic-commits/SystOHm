import postgres from 'postgres';

/**
 * Database access.
 *
 * `sys` is the privileged connection used only for authentication, background jobs and
 * administrative operations that have already passed an explicit permission check.
 *
 * `asUser` runs a callback in a transaction as the restricted `systohm_app` role with the
 * verified user id set, so PostgreSQL row-level security decides what is visible.
 */
type Sql = postgres.Sql<Record<string, unknown>>;
export type Tx = postgres.TransactionSql<Record<string, unknown>>;

const g = globalThis as unknown as { __systohmSql?: Sql };

function create(): Sql {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not configured');
  return postgres(url, {
    max: Number(process.env.DB_POOL_SIZE || 15),
    idle_timeout: 30,
    onnotice: () => {},
    transform: { column: { from: postgres.toCamel } },
  }) as unknown as Sql;
}

export const sys: Sql = g.__systohmSql ?? (g.__systohmSql = create());

export async function asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await sys.begin(async (tx) => {
    await tx`select set_config('app.user_id', ${userId}, true)`;
    await tx`set local role systohm_app`;
    return fn(tx as Tx);
  })) as T;
}

/** Run as system (no user) but inside a transaction, for multi-record consistency. */
export async function asSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await sys.begin(async (tx) => fn(tx as Tx))) as T;
}

export function isPermissionError(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  return code === '42501';
}

export { postgres };
