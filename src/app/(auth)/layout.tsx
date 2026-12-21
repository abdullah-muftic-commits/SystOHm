import { getSettings } from '@/lib/settings';

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const s = await getSettings();
  return (
    <main id="main" className="relative grid grid-cols-1 min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-[#07080D] text-[#EEF0F5] lg:flex lg:flex-col lg:justify-between p-12">
        {/* Dotted field, the same ground the network uses inside the app. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 [background-image:radial-gradient(circle_at_1px_1px,rgb(238_240_245/0.07)_1px,transparent_0)] [background-size:24px_24px]" />
        <div className="relative flex items-center gap-3">
          <svg viewBox="0 0 28 28" className="h-8 w-8" aria-hidden fill="none"><rect x={0.5} y={0.5} width={27} height={27} rx={8} fill="#1A1E28" stroke="#2F3545" /><path d="M8.6 12.2a5.6 5.6 0 0 1 9.9-2.2M19.4 15.8a5.6 5.6 0 0 1-9.9 2.2" stroke="#7FD1C7" strokeWidth={1.6} strokeLinecap="round" /><circle cx={14} cy={14} r={2.1} fill="#7FD1C7" /></svg>
          <span className="text-lg font-medium">{s.branding.platformName}</span>
          <span className="ml-auto rounded-md border border-white/15 px-1.5 py-0.5 font-mono text-[11px] text-white/70">CA25122</span>
        </div>
        <OneHealthLoop />
        <div className="relative max-w-lg">
          <p className="font-display text-[2.5rem] leading-[1.1]">Humans, animals and environments are connected. So is our work.</p>
          <p className="mt-5 text-[15px] leading-relaxed text-white/65">The shared workspace of {s.branding.actionName}: discussions, documents, decisions and deliverables, in one place for the four years of the Action and beyond.</p>
          <p className="mt-8 border-t border-white/10 pt-4 font-mono text-[11px] tabular-nums text-white/45">2026-10-23 – 2030-10-22 · Supported by COST (European Cooperation in Science and Technology)</p>
        </div>
      </aside>
      <section className="paper flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-[420px] animate-rise">{children}</div>
      </section>
    </main>
  );
}

/** The One Health loop: three domains that influence each other, around the shared work in the middle. */
function OneHealthLoop() {
  const N = [
    { x: 210, y: 52, label: 'Human health', c: '#F0896B', ly: -38 },
    { x: 370, y: 268, label: 'Animal & wildlife health', c: '#DDB65A', ly: 38 },
    { x: 50, y: 268, label: 'Ecosystems & environment', c: '#6FD39A', ly: 38 },
  ];
  const arc = (a: typeof N[number], b: typeof N[number]) => {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, cx = 210, cy = 196;
    const qx = mx + (mx - cx) * 0.55, qy = my + (my - cy) * 0.55;
    // Start and end on the rim of each circle, so the arrowhead is visible.
    const trim = (p: { x: number; y: number }) => { const dx = qx - p.x, dy = qy - p.y, l = Math.hypot(dx, dy); return [p.x + (dx / l) * 34, p.y + (dy / l) * 34]; };
    const [x1, y1] = trim(a), [x2, y2] = trim(b);
    return `M${x1} ${y1} Q${qx} ${qy} ${x2} ${y2}`;
  };
  return (
    <figure className="relative mx-auto my-6 w-full max-w-[460px]" aria-label="Human, animal and environmental health influence each other">
      <svg viewBox="-40 0 500 330" className="w-full" aria-hidden fill="none">
        <defs><marker id="oh-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1 9 5 1 9" stroke="#8A92A5" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" fill="none" /></marker></defs>
        {N.map((a, i) => { const b = N[(i + 1) % 3]; return <path key={i} d={arc(a, b)} stroke="#2F3545" strokeWidth={1.5} markerEnd="url(#oh-arrow)" />; })}
        {N.map((n) => <line key={n.label} x1={210} y1={196} x2={n.x} y2={n.y} stroke="#7FD1C7" strokeOpacity={0.35} strokeWidth={1} strokeDasharray="2 6" strokeLinecap="round" />)}
        <circle cx={210} cy={196} r={40} fill="#11141C" stroke="#7FD1C7" strokeWidth={1.5} />
        <circle cx={210} cy={196} r={52} stroke="#7FD1C7" strokeOpacity={0.25} />
        <text x={210} y={192} textAnchor="middle" fill="#EEF0F5" fontSize={13}>One Health</text>
        <text x={210} y={210} textAnchor="middle" fill="#7FD1C7" fontSize={11} className="font-mono">CA25122</text>
        {N.map((n) => (
          <g key={n.label}>
            <circle cx={n.x} cy={n.y} r={26} fill="#11141C" stroke={n.c} strokeWidth={1.5} />
            <circle cx={n.x} cy={n.y} r={5} fill={n.c} />
            <text x={n.x} y={n.y + n.ly} textAnchor="middle" fill="#C3C8D4" fontSize={13}>{n.label}</text>
          </g>
        ))}
      </svg>
    </figure>
  );
}
