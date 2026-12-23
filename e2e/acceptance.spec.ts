/**
 * Essential acceptance tests (specification section 28), run through the browser against the real
 * backend with several demo accounts. Each test notes the acceptance criterion it demonstrates.
 */
import { test, expect, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { db, demo, login, rid, session, uid, PROTOCOL, WG2_INTERNAL, GLOSSARY } from './helpers';

test.afterAll(async () => { await db.end({ timeout: 5 }); });

test('1 · a member belongs to two Working Groups with a different role in each', async ({ page }) => {
  await login(page, 'ines.duarte');
  await page.goto('/wg/wg2');
  await expect(page.getByText('You co-lead this group')).toBeVisible();
  await page.goto('/wg/wg1');
  await expect(page.getByText('You are a member', { exact: true })).toBeVisible();
  await expect(page.getByText('You co-lead this group')).toHaveCount(0);
});

test('2 · a WG leader manages their own group without access to another group', async ({ page }) => {
  await login(page, 'wg1.leader');
  await page.goto('/wg/wg1/customise');
  await expect(page.getByText('Workspace settings for')).toBeVisible();
  await page.goto('/wg/wg2/customise');
  await expect(page.getByText('Not available')).toBeVisible();
  const res = await page.goto(`/docs/${await rid(WG2_INTERNAL)}`);
  expect(res?.status()).toBe(404);
});

test('3 · the Action-wide Coordinator monitors exactly the authorised groups', async ({ page }) => {
  await login(page, 'coordinator');
  await page.goto('/coordination');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // WG1 is authorised read-only in the coordinator access table: its internal protocol is readable.
  expect((await page.goto(`/docs/${await rid(PROTOCOL)}`))?.status()).toBe(200);
  // Remove the authorisation: access ends at once.
  const c = await uid('coordinator');
  const [row] = await db`select * from coordinator_access where user_id = ${c} and group_id = (select id from groups where code = 'WG1')`;
  await db`delete from coordinator_access where user_id = ${c} and group_id = (select id from groups where code = 'WG1')`;
  try {
    expect((await page.goto(`/docs/${await rid(PROTOCOL)}`))?.status()).toBe(404);
  } finally {
    await db`insert into coordinator_access ${db(row as Record<string, unknown>)}`;
  }
});

test('4 · two people edit the same document at the same time without losing changes', async ({ browser }) => {
  const id = await rid(PROTOCOL);
  const a = await session(browser, 'wg1.leader');
  const b = await session(browser, 'hanna.kowal');
  for (const s of [a, b]) { await s.page.goto(`/docs/${id}`); await expect(s.page.locator('[contenteditable="true"]').first()).toBeVisible({ timeout: 30_000 }); }
  const tagA = `alpha-${Date.now()}`, tagB = `beta-${Date.now()}`;
  const type = async (p: typeof a.page, t: string) => { const ed = p.locator('[contenteditable="true"]').first(); await ed.click(); await p.keyboard.press('Control+End'); await p.keyboard.press('Enter'); await p.keyboard.type(t, { delay: 15 }); };
  await Promise.all([type(a.page, tagA), type(b.page, tagB)]);
  for (const s of [a, b]) { await expect(s.page.getByText(tagA)).toBeVisible({ timeout: 20_000 }); await expect(s.page.getByText(tagB)).toBeVisible({ timeout: 20_000 }); }
  // Both edits are persisted on the server.
  await expect.poll(async () => { const [d] = await db<{ t: string }[]>`select content_json::text as t from documents where resource_id = ${id}`; return d.t.includes(tagA) && d.t.includes(tagB); }, { timeout: 30_000 }).toBe(true);
  await a.ctx.close(); await b.ctx.close();
});

test('5 · a document can be restored to an earlier version', async ({ page }) => {
  const id = await rid(PROTOCOL);
  const before = await db<{ n: number }[]>`select max(version_number)::int as n from document_versions where resource_id = ${id}`;
  await login(page, 'wg1.leader');
  await page.goto(`/docs/${id}/versions`);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Restore' }).last().click();
  await page.waitForURL(`**/docs/${id}`);
  const [after] = await db<{ n: number; kind: string }[]>`select version_number as n, kind from document_versions where resource_id = ${id} order by version_number desc limit 1`;
  expect(after.n).toBeGreaterThan(before[0].n);
  expect(after.kind).toBe('restore');
});

test('6 · a file upload produces a genuine audit record with the right user and time', async ({ page }) => {
  await login(page, 'hanna.kowal');
  const started = new Date(Date.now() - 2000);
  const name = `e2e-upload-${Date.now()}.txt`;
  const res = await page.request.post('/api/files/upload', { multipart: { files: { name, mimeType: 'text/plain', buffer: Buffer.from('Acceptance test file') }, group_id: (await db`select id from groups where code = 'WG1'`)[0].id as string } });
  expect(res.ok(), await res.text()).toBe(true);
  const [a] = await db<{ actorId: string; actorName: string; occurredAt: Date; eventType: string }[]>`
    select actor_id, actor_name, occurred_at, event_type from audit_log where resource_title = ${name} order by id desc limit 1`;
  expect(a.actorId).toBe(await uid('hanna.kowal'));
  expect(a.actorName).toContain('Hanna Kowal');
  expect(a.eventType).toMatch(/^file\./);
  expect(a.occurredAt.getTime()).toBeGreaterThanOrEqual(started.getTime());
});

test('7 · a collaboration request is created, assigned, discussed and completed across groups', async ({ browser }) => {
  const title = `E2E request ${Date.now()}`;
  const asker = await session(browser, 'wg1.leader');
  await asker.page.goto('/hub?new=1');
  const dlg = asker.page.getByRole('dialog');
  await dlg.getByLabel('What do you need?').fill(title);
  const from = dlg.getByLabel('Asking on behalf of');
  await from.selectOption((await from.locator('option', { hasText: 'WG1' }).getAttribute('value'))!);
  await dlg.getByRole('group', { name: 'Groups to ask' }).getByText('WG2', { exact: true }).click();
  await dlg.getByRole('button', { name: 'Send request' }).click();
  await asker.page.waitForURL(/\/hub\/requests\//);
  const requestUrl = asker.page.url();
  // WG2's leader accepts (assignment) and the request is discussed in its channel.
  const helper = await session(browser, 'wg2.leader');
  await helper.page.goto(requestUrl);
  await helper.page.getByRole('button', { name: 'Accept' }).click();
  await helper.page.getByRole('dialog').getByLabel(/Note/).fill('Ana will review this.');
  await helper.page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(helper.page.getByRole('dialog')).toHaveCount(0);
  const [req] = await db<{ channelId: string; id: string }[]>`select c.channel_id, c.resource_id as id from collab_requests c join resources r on r.id = c.resource_id where r.title = ${title}`;
  await helper.page.goto(`/messages/${req.channelId}`);
  const box = helper.page.getByPlaceholder(/^Message #/);
  await box.fill('Draft comments are in the shared folder.'); await box.press('Enter');
  await expect(helper.page.getByText('Draft comments are in the shared folder.').first()).toBeVisible();
  // The requester closes it with an outcome.
  await asker.page.reload();
  await asker.page.getByRole('button', { name: 'Close as completed' }).click();
  await asker.page.getByRole('dialog').getByLabel('Outcome').fill('Comments received and incorporated.');
  const outputId = await rid('[Example] Report on uses of systems thinking in One Health implementation');
  const docId = await rid(PROTOCOL);
  const [version] = await db<{ id: string }[]>`select id from document_versions where resource_id = ${docId} order by version_number limit 1`;
  await dlg.getByLabel('Supporting document').selectOption(docId);
  await dlg.getByLabel('Saved version').selectOption(version.id);
  await dlg.getByLabel('Related decision').selectOption(await rid('Adopt the JBI methodology for the WG1 scoping review'));
  await dlg.getByLabel('Related deliverable').selectOption(outputId);
  await asker.page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => (await db<{ s: string }[]>`select request_status as s from collab_requests where resource_id = ${req.id}`)[0].s).toBe('completed');
  const [{ n }] = await db<{ n: number }[]>`select count(*)::int as n from messages where channel_id = ${req.channelId} and deleted_at is null`;
  expect(n).toBeGreaterThan(0);
  await asker.page.goto('/deliverables/' + outputId);
  await expect(asker.page.getByText('Comments received and incorporated.').first()).toBeVisible();
  await expect(asker.page.locator('a[href="/docs/' + docId + '/versions?view=' + version.id + '"]').first()).toBeVisible();
  await helper.page.goto('/deliverables/' + outputId);
  await expect(helper.page.locator('a[href*="' + docId + '"]')).toHaveCount(0);
  await asker.ctx.close(); await helper.ctx.close();
});

test('8 · a private document is not reachable by URL, search or API', async ({ page }) => {
  const id = await rid(PROTOCOL);
  await login(page, 'wg4.leader');
  expect((await page.goto(`/docs/${id}`))?.status()).toBe(404);
  const search = await page.request.get('/api/search?q=Scoping%20review%20protocol');
  expect(await search.text()).not.toContain('Scoping review protocol');
  expect((await page.request.get(`/api/docs/${id}/export?format=md`)).status()).toBe(404);
  await page.goto('/search?q=Scoping+review+protocol');
  await expect(page.getByText('Scoping review protocol: systems thinking')).toHaveCount(0);
});

test('9 · one shared resource appears in several groups without copies', async ({ page }) => {
  const id = await rid(GLOSSARY);
  const groups = await db<{ code: string }[]>`select g.code from resource_groups rg join groups g on g.id = rg.group_id where rg.resource_id = ${id} order by g.code`;
  expect(groups.length).toBeGreaterThanOrEqual(2);
  await login(page, 'ana.ribeiro'); // WG2 member; the glossary belongs to WG4
  expect((await page.goto(`/docs/${id}`))?.status()).toBe(200);
  await page.goto('/wg/wg2/documents');
  const row = page.getByRole('link', { name: new RegExp(GLOSSARY) }).first();
  await expect(row).toBeVisible();
  await expect(page.getByText('↔ WG1, WG2').first()).toBeVisible(); // the same item, marked as shared — no copy
});

test('10 · meeting decisions are linked to tasks and deliverables', async ({ page }) => {
  const id = await rid('Adopt the JBI methodology for the WG1 scoping review');
  await login(page, 'wg1.leader');
  await page.goto(`/decisions/${id}`);
  await expect(page.getByRole('link', { name: /WG1 kick-off|monthly call|meeting/i }).first()).toBeVisible();
  await expect(page.getByText(/\[Example\] Report on uses of systems thinking/).first()).toBeVisible();
  // Link a task from the decision.
  await page.getByLabel('Find item to link').fill('screening');
  await page.getByRole('button', { name: /Set up screening tool accounts/ }).click();
  await expect(page.getByRole('link', { name: /Set up screening tool accounts/ }).first()).toBeVisible();
  const task = await rid('Set up screening tool accounts');
  const [{ n }] = await db<{ n: number }[]>`select count(*)::int as n from resource_links where from_id = ${id} and to_id = ${task}`;
  expect(n).toBe(1);
  await db`delete from resource_links where from_id = ${id} and to_id = ${task}`;
});

test('11 · a deactivated user immediately loses access', async ({ browser }) => {
  const victim = await session(browser, 'hanna.kowal');
  const id = await rid(PROTOCOL);
  expect((await victim.page.goto(`/docs/${id}`))?.status()).toBe(200);
  const admin = await session(browser, 'admin');
  const h = await uid('hanna.kowal');
  try {
    // The administrator deactivates the account with the normal control…
    await admin.page.goto('/admin/users?q=Hanna');
    const row = admin.page.getByRole('row').filter({ hasText: 'Hanna Kowal' });
    admin.page.once('dialog', (d) => d.accept());
    await row.getByRole('button', { name: 'Deactivate' }).click();
    await expect.poll(async () => (await db<{ s: string }[]>`select status::text as s from users where id = ${h}`)[0].s).toBe('deactivated');
    // …and the very next request from the open session is refused.
    await victim.page.goto(`/docs/${id}`);
    expect(victim.page.url()).toMatch(/\/login/);
    expect((await victim.page.request.get(`/api/docs/${id}/export?format=md`)).status()).toBeGreaterThanOrEqual(401);
  } finally {
    await db`update users set status = 'active', deactivated_at = null where id = ${h}`;
    await victim.ctx.close(); await admin.ctx.close();
  }
});

test('12 · documents and metadata can be exported', async ({ page }) => {
  const id = await rid(PROTOCOL);
  await login(page, 'wg1.leader');
  for (const f of ['md', 'html', 'docx']) {
    const r = await page.request.get(`/api/docs/${id}/export?format=${f}`);
    expect(r.status(), f).toBe(200);
    expect((await r.body()).length).toBeGreaterThan(100);
  }
  const csv = await page.request.get('/api/reports/progress?group=WG1&format=csv');
  expect(await csv.text()).toContain('progressPercent');
  await login(page, 'admin');
  const zip = await page.request.get('/api/export/workspace?files=0');
  expect(zip.headers()['content-type']).toBe('application/zip');
  expect((await zip.body()).subarray(0, 2).toString()).toBe('PK');
});

test('13 · core workflows work on a phone', async ({ browser }) => {
  const { ctx, page } = await session(browser, 'hanna.kowal', { ...devices['iPhone 13'] });
  for (const width of [320, 430, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ['/', '/wg/wg1', '/repository', '/tasks', '/messages', '/calendar']) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(page.locator('main')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path + ' at ' + width).toBeLessThanOrEqual(width + 1);
      if (path === '/') {
        const button = page.getByRole('button', { name: 'Acknowledge', exact: true }).first();
        await expect(button).toBeInViewport();
      }
      if (path === '/tasks') await expect(page.getByRole('tab', { name: 'List' })).toHaveAttribute('aria-selected', 'true');
      if (path === '/calendar') await expect(page).toHaveURL(/view=list/);
    }
  }
  await expect(page.getByRole('navigation', { name: 'Quick' })).toBeVisible();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible();
  await ctx.close();
});

test('14 · data is stored durably, not in server memory', async ({ page }) => {
  // The application keeps no state of its own: every change is committed to PostgreSQL before it is acknowledged.
  // The full restart procedure is checked by scripts/verify-restart.sh (see docs/BACKUP_AND_RECOVERY.md).
  await login(page, 'wg1.leader');
  const title = `Durability check ${Date.now()}`;
  await page.goto('/tasks?new=1');
  await page.getByRole('dialog').getByLabel('What needs doing?').fill(title);
  await page.getByRole('dialog').getByRole('button', { name: 'Create task' }).click();
  await expect.poll(async () => (await db`select 1 from resources where title = ${title} and kind = 'task'`).length).toBe(1);
  const fresh = (await import('postgres')).default(process.env.DATABASE_URL!, { max: 1 });
  expect((await fresh`select 1 from resources where title = ${title}`).length).toBe(1);
  await fresh.end();
});

test('15 · the backup and restore procedure is documented and scripted', async () => {
  // The procedure itself is exercised by scripts/verify-backup.sh, which restores a fresh backup into a
  // scratch database and compares row counts; here we check the scripts exist and are wired up.
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  expect(pkg.scripts.backup).toContain('backup.sh');
  expect(pkg.scripts.restore).toContain('restore.sh');
  expect(readFileSync('scripts/backup.sh', 'utf8')).toContain('pg_dump');
  expect(readFileSync('scripts/restore.sh', 'utf8')).toContain('pg_restore');
});

test('16 · permission changes during editing do not leave unauthorised access', async ({ browser }) => {
  const id = await rid(PROTOCOL);
  const h = await uid('hanna.kowal');
  const { ctx, page } = await session(browser, 'hanna.kowal');
  await page.goto(`/docs/${id}`);
  await expect(page.locator('[contenteditable="true"]').first()).toBeVisible({ timeout: 30_000 });
  const [m] = await db`select * from group_memberships where user_id = ${h} and group_id = (select id from groups where code = 'WG1')`;
  await db`delete from group_memberships where user_id = ${h} and group_id = (select id from groups where code = 'WG1')`;
  await db`select pg_notify('sc_events', ${JSON.stringify({ t: 'perm' })})`; // what the membership actions broadcast
  try {
    // The open editor loses write access, and every new request is refused.
    await expect(page.locator('[contenteditable="true"]')).toHaveCount(0, { timeout: 30_000 });
    expect((await page.request.get(`/api/docs/${id}/export?format=md`)).status()).toBe(404);
    expect((await page.goto(`/docs/${id}`))?.status()).toBe(404);
  } finally {
    await db`insert into group_memberships ${db(m as Record<string, unknown>)}`;
    await ctx.close();
  }
});

test('17 · Home separates invitations, confirmed meetings and visible group events', async ({ page }) => {
  await login(page, 'coordinator');
  const header = page.locator('main header').first();
  await expect(header).toContainText('Cross-WG methods alignment');
  await expect(header).not.toContainText('WG1 monthly call');
  await expect(page.getByRole('heading', { name: 'Needs follow-up' })).toBeVisible();

  await login(page, 'hanna.kowal');
  const user = await uid('hanna.kowal');
  const meeting = await rid('WG1 monthly call');
  const invitation = page.locator('li').filter({ has: page.getByRole('link', { name: /WG1 monthly call/ }) }).filter({ has: page.getByRole('radiogroup') });
  try {
    await expect(header).not.toContainText('WG1 monthly call');
    await invitation.getByRole('radio', { name: 'Going' }).click();
    await expect(header).toContainText('WG1 monthly call');
    await expect(invitation).toHaveCount(0);
    await db`update meeting_participants set rsvp='no' where meeting_id=${meeting} and user_id=${user}`;
    await page.reload();
    await expect(header).not.toContainText('WG1 monthly call');
  } finally {
    await db`update meeting_participants set rsvp='invited' where meeting_id=${meeting} and user_id=${user}`;
  }
});

test('18 · repository browses root documents and respects folder search scope', async ({ page }) => {
  await login(page, 'hanna.kowal');
  await page.goto('/repository');
  const list = page.getByRole('list', { name: 'Repository records' });
  await expect(list.getByRole('link', { name: PROTOCOL })).toBeVisible();
  await page.getByRole('link', { name: 'Folders', exact: true }).click();
  await list.getByRole('link', { name: 'Literature and search strategy' }).click();
  await expect(page.getByRole('navigation', { name: 'Folder path' })).toContainText('Literature and search strategy');
  await expect(page.locator('input[name="folder"]')).toHaveValue(await rid('Literature and search strategy'));
  await page.getByRole('textbox', { name: 'Search the repository' }).fill('Glossary');
  await page.getByRole('button', { name: 'Run search' }).click();
  await expect(page.getByText('No records match these filters')).toBeVisible();
  await page.getByLabel('Search scope').selectOption('all');
  await page.getByRole('button', { name: 'Run search' }).click();
  await expect(list.getByRole('link', { name: GLOSSARY })).toBeVisible();
});

test('19 · personal order survives reload and view choices persist on phones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'hanna.kowal');
  const user = await uid('hanna.kowal');
  const [original] = await db`select home_layout from user_preferences where user_id=${user}`;
  try {
    await page.getByRole('button', { name: 'Customise', exact: true }).click();
    const up = page.getByLabel('Move up Confirmed meetings');
    while (await up.isEnabled()) await up.click();
    await page.getByRole('button', { name: 'Save layout' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.reload();
    const meetings = await page.getByRole('heading', { name: 'Confirmed meetings' }).boundingBox();
    const actions = await page.getByRole('heading', { name: 'Needs a response' }).boundingBox();
    expect(meetings!.y).toBeLessThan(actions!.y);
    await page.goto('/tasks');
    await expect(page).toHaveURL(/view=list/);
    await page.getByRole('tab', { name: 'Board' }).click();
    await expect(page).toHaveURL(/view=board/);
    await page.goto('/tasks');
    await expect(page).toHaveURL(/view=board/);
  } finally {
    await db`update user_preferences set home_layout=${original.homeLayout ? db.json(original.homeLayout) : null} where user_id=${user}`;
  }
});
