import { getSettings } from '@/lib/settings';
import { Pattern, Mark } from '@/components/pattern';

/** The Working Groups' and committee's patterns, in their default colours. */
const WALL = [{ code: 'WG1', color: '#D9482B' }, { code: 'WG2', color: '#E5A220' }, { code: 'WG4', color: '#5B4BA6' }, { code: 'WG3', color: '#23795A' }, { code: 'MC', color: '#1F4E8C' }, { code: 'WG5', color: '#148294' }];

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const s = await getSettings();
  return (
    <main id="main" className="relative grid grid-cols-1 min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden lg:block">
        <div aria-hidden className="absolute inset-0 grid grid-cols-2 grid-rows-3">
          {WALL.map((g) => <Pattern key={g.code} code={g.code} color={g.color} cols={4} rows={3} className="h-full w-full" />)}
        </div>
        <div className="absolute bottom-0 left-0 max-w-[34rem] bg-[#17191F] p-10 text-white">
          <p className="font-display text-[2.5rem] leading-[1.05]">Humans, animals and environments are connected. So is our work.</p>
          <p className="mt-4 text-[17px] leading-relaxed text-white/80">The shared workspace of {s.branding.actionName}.</p>
          <p className="mt-6 text-sm text-white/70">23 October 2026 to 22 October 2030. Supported by COST (European Cooperation in Science and Technology).</p>
        </div>
      </aside>
      <section className="paper flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-[420px]">
          <div className="mb-10 flex items-center gap-3 text-xl font-bold tracking-tight">{s.branding.logoDataUrl ? <img src={s.branding.logoDataUrl} alt="" className="h-9 w-9 object-cover" /> : <Mark className="h-9 w-9" />}{s.branding.platformName}</div>
          {children}
        </div>
      </section>
    </main>
  );
}
