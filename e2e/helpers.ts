import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';

export const PASSWORD = process.env.DEMO_PASSWORD || 'systohm-demo-2026';
export const demo = (n: string) => (n.includes('@') ? n : `${n}@demo.systohm.example`);

/** Direct database access, used only to verify what the application stored (and to undo test changes). */
export const db = postgres(process.env.DATABASE_URL!, { max: 2, transform: postgres.camel, onnotice: () => {} });

export async function login(page: Page, who: string) {
  await db`delete from rate_limits`;
  await page.context().clearCookies();
  await page.goto('/login');
  await page.fill('#email', demo(who));
  await page.fill('#password', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}
export async function session(browser: Browser, who: string, opts: Parameters<Browser['newContext']>[0] = {}): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  await login(page, who);
  return { ctx, page };
}
export async function rid(title: string) {
  const [r] = await db<{ id: string }[]>`select id from resources where title = ${title} and deleted_at is null`;
  expect(r, `seed item “${title}”`).toBeTruthy();
  return r.id;
}
export async function uid(who: string) {
  const [u] = await db<{ id: string }[]>`select id from users where email = ${demo(who)}`;
  return u.id;
}
export const PROTOCOL = 'Scoping review protocol: systems thinking tools in One Health implementation';
export const WG2_INTERNAL = 'Collaboration gap analysis framework (draft)';
export const GLOSSARY = 'Glossary of systems thinking terms';
