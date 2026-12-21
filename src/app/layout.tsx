import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import './globals.css';
import { Toaster } from '@/components/ui-client';
import { fontVariables } from './fonts';
import { getSettings } from '@/lib/settings';
import { DEFAULT_TYPEFACE, isTypeface } from '@/lib/typefaces';

export const metadata: Metadata = {
  title: { default: 'SystOHm Connect', template: '%s · SystOHm Connect' },
  description: 'Collaboration and knowledge workspace of COST Action CA25122 — Systems Thinking for One Health implementation (SystOHm).',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#F5F7FA' }, { media: '(prefers-color-scheme: dark)', color: '#0B0D14' }],
};

const themeScript = `(function(){try{var m=document.cookie.match(/(?:^|; )sc_theme=([^;]+)/);var t=m?m[1]:'dark';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get('sc_theme')?.value;
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  // The typeface pairing is a no-code setting; fall back to the default if settings cannot be read (e.g. database offline).
  const typeface = await getSettings().then((s) => s.branding.typeface, () => DEFAULT_TYPEFACE);
  return (
    <html lang="en" data-type={isTypeface(typeface) ? typeface : DEFAULT_TYPEFACE} className={`${fontVariables} ${theme === 'dark' || !theme ? 'dark' : ''}`} suppressHydrationWarning>
      <head><script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body className="min-h-dvh">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:border focus:border-line focus:bg-surface focus:px-4 focus:py-2">Skip to content</a>
        <Toaster>{children}</Toaster>
      </body>
    </html>
  );
}
