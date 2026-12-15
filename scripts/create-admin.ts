/*
 * Creates the first Super Administrator account (or promotes an existing account).
 *   npx tsx scripts/create-admin.ts <email> "<Full name>"
 * The password is read from the ADMIN_PASSWORD environment variable or asked for interactively.
 * The Super Administrator role is technical: it does not grant access to confidential research content.
 * Sign in afterwards and enable two-factor authentication in Settings → Security.
 */
import postgres from 'postgres';
import { hash } from '@node-rs/argon2';
import { createInterface } from 'node:readline/promises';
import { loadEnv } from './env';

loadEnv();
const [email, name] = process.argv.slice(2);
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) {
  console.error('Usage: npx tsx scripts/create-admin.ts <email> "<Full name>"');
  process.exit(2);
}
let pw = process.env.ADMIN_PASSWORD ?? '';
if (!pw) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  pw = await rl.question('Password (at least 12 characters): ');
  rl.close();
}
if (pw.length < 12) { console.error('Use a password of at least 12 characters.'); process.exit(2); }

const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
try {
  await sql.begin(async (tx) => {
    const passwordHash = await hash(pw, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
    const [u] = await tx<{ id: string }[]>`
      insert into users(email, password_hash, status, approved_at) values (${email}, ${passwordHash}, 'active', now())
      on conflict (email) do update set password_hash = excluded.password_hash, status = 'active'
      returning id`;
    await tx`insert into profiles(user_id, full_name) values (${u.id}, ${name}) on conflict (user_id) do nothing`;
    await tx`insert into user_preferences(user_id) values (${u.id}) on conflict do nothing`;
    await tx`insert into user_roles(user_id, role_id) select ${u.id}, id from roles where key = 'super_admin'
             and not exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = ${u.id} and r.key = 'super_admin')`;
    await tx`select app.audit('user.admin_bootstrapped', null, null, null, ${tx.json({ email } as never)}, null, true, 'cli')`;
    console.log(`Super Administrator ready: ${email}`);
  });
} finally {
  await sql.end();
}
