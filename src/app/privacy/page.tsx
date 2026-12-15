import Link from 'next/link';
import { getSettings } from '@/lib/settings';
import { getCurrentUser } from '@/lib/auth';
import { renderMarkdown } from '@/lib/markdown';

export const metadata = { title: 'Privacy notice' };

/** Public page: people must be able to read it before signing in. Text is edited by administrators. */
export default async function PrivacyPage() {
  const [s, u] = await Promise.all([getSettings(), getCurrentUser()]);
  const text = s.pages.privacyNotice.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String((s.retention as Record<string, unknown>)[k] ?? `{{${k}}}`));
  return (
    <main id="main" className="paper min-h-dvh px-5 py-12">
      <div className="mx-auto max-w-3xl animate-rise">
        <Link href={u ? '/' : '/login'} className="inline-flex items-center gap-2 text-sm text-muted hover:text-ink">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-primary font-display font-bold text-primary-fg">{s.branding.logoText}</span>{s.branding.platformName}
        </Link>
        <h1 className="mt-8 font-display text-4xl font-semibold text-ink">Privacy notice</h1>
        <p className="mt-2 text-muted">{s.branding.actionName}</p>
        <article className="prose-sc mt-8 rounded-2xl border border-line bg-surface p-8 shadow-sm [&_table]:w-full [&_table]:text-sm [&_td]:border-t [&_td]:border-line [&_td]:p-2 [&_th]:p-2 [&_th]:text-left" dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }} />
        <p className="mt-6 text-xs text-muted">{u ? <>Your data tools are in <Link href="/settings?tab=privacy" className="text-primary hover:underline">Settings → Privacy &amp; data</Link>.</> : 'Questions? Contact the data controller named above.'}</p>
      </div>
    </main>
  );
}
