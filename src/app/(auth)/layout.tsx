import { getSettings } from '@/lib/settings';

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const s = await getSettings();
  return (
    <main id="main" className="relative grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-[#163020] text-[#EEF1EC] lg:flex lg:flex-col lg:justify-between p-12">
        {/* A quiet hairline grid, like ruled archival paper. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.05] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:48px_48px]" />
        <div className="relative flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-sm border border-white/25 font-display text-xl text-white">{s.branding.logoText}</span>
          <span className="font-display text-xl">{s.branding.platformName}</span>
          <span className="ml-auto border border-white/25 px-1.5 py-0.5 font-mono text-[11px] tracking-[0.08em] text-white/80">CA25122</span>
        </div>
        <div className="relative max-w-md animate-rise">
          <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-white/55">COST Action · One Health</p>
          <p className="mt-3 font-display text-4xl leading-tight">Humans, animals and environments are connected. So is our work.</p>
          <p className="mt-5 leading-relaxed text-white/70">The shared workspace of {s.branding.actionName}: discussions, documents, decisions and deliverables — in one calm place, for the four years of the Action and beyond.</p>
          <ul className="mt-6 flex flex-wrap gap-1.5 text-xs" aria-label="One Health domains">
            {[['Human health', '#C85A32'], ['Animal & wildlife health', '#C9A23A'], ['Ecosystems & environment', '#6FAF83']].map(([l, c]) => (
              <li key={l} className="inline-flex items-center gap-1.5 rounded-sm border border-white/20 px-2 py-0.5 text-white/80"><span aria-hidden className="h-2 w-2" style={{ background: c }} />{l}</li>
            ))}
          </ul>
        </div>
        <p className="relative border-t border-white/15 pt-4 font-mono text-[11px] tabular-nums tracking-[0.02em] text-white/55">2026-10-23 – 2030-10-22 · Supported by COST (European Cooperation in Science and Technology)</p>
      </aside>
      <section className="paper flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-[420px] animate-rise">{children}</div>
      </section>
    </main>
  );
}
