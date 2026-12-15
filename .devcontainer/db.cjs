// Small database helper for the demo scripts: `node .devcontainer/db.cjs wait|users`.
const { readFileSync, existsSync } = require('node:fs');
const pg = require('postgres'); const postgres = pg.default ?? pg;
if (existsSync('.env')) for (const line of readFileSync('.env', 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const cmd = process.argv[2];
(async () => {
  for (let i = 0; i < 60; i++) {
    const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {}, connect_timeout: 3 });
    try {
      if (cmd === 'users') {
        const [{ n }] = await sql`select (case when to_regclass('public.users') is null then 0 else (select count(*) from users) end)::int as n`;
        console.log(n);
      } else await sql`select 1`;
      await sql.end(); process.exit(0);
    } catch (e) {
      await sql.end({ timeout: 1 }).catch(() => {});
      if (cmd === 'users') { console.error(e.message); process.exit(1); }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  console.error('The database did not become available.'); process.exit(1);
})();
