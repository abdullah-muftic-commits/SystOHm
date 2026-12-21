'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Maximize2, Minus, Plus } from 'lucide-react';

export type NetNode = { id: string; label: string; type: 'group' | 'person'; color: string; sub?: string; href?: string; weight?: number };
export type NetEdge = { a: string; b: string; kind: 'member' | 'collab' | 'request'; w: number; label?: string };

type Sim = { x: number; y: number; vx: number; vy: number; fixed?: boolean };

/**
 * A small dependency-free force layout rendered in SVG. Works with keyboard (Tab through nodes, Enter opens),
 * honours prefers-reduced-motion (settles the layout before first paint) and offers a text alternative below.
 */
export function NetworkGraph({ nodes, edges, height = 620 }: { nodes: NetNode[]; edges: NetEdge[]; height?: number }) {
  const router = useRouter();
  const svgRef = useRef<SVGSVGElement>(null);
  const sim = useRef<Map<string, Sim>>(new Map());
  const [, setTick] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const [show, setShow] = useState({ member: true, collab: true, request: true });
  const drag = useRef<{ id?: string; panX?: number; panY?: number; sx: number; sy: number; moved: boolean } | null>(null);
  const W = 1000, H = height;

  const neighbours = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const e of edges) { m.set(e.a, (m.get(e.a) ?? new Set()).add(e.b)); m.set(e.b, (m.get(e.b) ?? new Set()).add(e.a)); }
    return m;
  }, [edges]);

  useEffect(() => {
    const s = sim.current;
    const groups = nodes.filter((n) => n.type === 'group');
    nodes.forEach((n, i) => {
      if (s.has(n.id)) return;
      if (n.type === 'group') {
        const a = (groups.indexOf(n) / Math.max(1, groups.length)) * Math.PI * 2;
        s.set(n.id, { x: W / 2 + Math.cos(a) * 220, y: H / 2 + Math.sin(a) * 180, vx: 0, vy: 0 });
      } else {
        const a = (i * 2.399) % (Math.PI * 2);
        s.set(n.id, { x: W / 2 + Math.cos(a) * (120 + (i % 7) * 30), y: H / 2 + Math.sin(a) * (100 + (i % 5) * 30), vx: 0, vy: 0 });
      }
    });
    const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let alpha = 1, raf = 0;
    const step = () => {
      const arr = nodes.map((n) => [n, s.get(n.id)!] as const);
      for (let i = 0; i < arr.length; i++) {
        const [na, a] = arr[i];
        for (let j = i + 1; j < arr.length; j++) {
          const [nb, b] = arr[j];
          let dx = a.x - b.x, dy = a.y - b.y; let d2 = dx * dx + dy * dy;
          if (d2 < 1) { dx = Math.random(); dy = Math.random(); d2 = 1; }
          const rep = (na.type === 'group' || nb.type === 'group' ? 5200 : 1500) / d2;
          const d = Math.sqrt(d2);
          a.vx += (dx / d) * rep * alpha; a.vy += (dy / d) * rep * alpha; b.vx -= (dx / d) * rep * alpha; b.vy -= (dy / d) * rep * alpha;
        }
      }
      for (const e of edges) {
        const a = s.get(e.a), b = s.get(e.b); if (!a || !b) continue;
        const target = e.kind === 'member' ? 95 : e.kind === 'request' ? 260 : 120;
        const dx = b.x - a.x, dy = b.y - a.y; const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = ((d - target) / d) * (e.kind === 'member' ? 0.05 : 0.015 * Math.min(3, e.w)) * alpha;
        a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
      }
      for (const [, p] of arr) {
        p.vx += (W / 2 - p.x) * 0.004 * alpha; p.vy += (H / 2 - p.y) * 0.004 * alpha;
        if (!p.fixed) { p.x += p.vx; p.y += p.vy; }
        p.vx *= 0.55; p.vy *= 0.55;
        p.x = Math.max(30, Math.min(W - 30, p.x)); p.y = Math.max(30, Math.min(H - 30, p.y));
      }
      alpha = Math.max(0.02, alpha * 0.985);
    };
    if (reduce) { for (let i = 0; i < 300; i++) step(); setTick((t) => t + 1); return; }
    for (let i = 0; i < 40; i++) step();
    const loop = () => { step(); setTick((t) => t + 1); if (alpha > 0.03 || drag.current?.id) raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [nodes, edges, H]);

  const toSvg = (cx: number, cy: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    const px = ((cx - r.left) / r.width) * W, py = ((cy - r.top) / r.height) * H;
    return { x: (px - view.x) / view.k, y: (py - view.y) / view.k };
  };
  const kick = () => {
    // restart a short animation after dragging
    const s = sim.current; let n = 0;
    const loop = () => { n++; for (const e of edges) { const a = s.get(e.a), b = s.get(e.b); if (!a || !b) continue; const dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy) || 1; const f = ((d - (e.kind === 'member' ? 95 : 140)) / d) * 0.02; if (!a.fixed) { a.x += dx * f; a.y += dy * f; } if (!b.fixed) { b.x -= dx * f; b.y -= dy * f; } } setTick((t) => t + 1); if (n < 30) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  };

  const active = hover ? new Set([hover, ...(neighbours.get(hover) ?? [])]) : null;
  const visibleEdges = edges.filter((e) => show[e.kind]);
  const maxW = Math.max(1, ...edges.filter((e) => e.kind !== 'member').map((e) => e.w));

  return (
    <div className="relative">
      <div className="absolute left-3 top-3 z-10 flex flex-wrap gap-1.5 text-xs">
        {([['member', 'Group membership'], ['collab', 'Worked together'], ['request', 'Cross-WG requests']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setShow((s) => ({ ...s, [k]: !s[k] }))} aria-pressed={show[k]}
            className={`flex items-center gap-1.5 rounded-sm border px-2.5 py-1 font-medium backdrop-blur transition ${show[k] ? 'border-line-strong bg-surface/90 text-ink' : 'border-line bg-surface/60 text-muted line-through'}`}>
            <span className={`h-0.5 w-4 rounded ${k === 'member' ? 'bg-line-strong' : k === 'collab' ? 'bg-accent' : 'border-t-2 border-dashed border-ochre'}`} />{l}
          </button>
        ))}
      </div>
      <div className="absolute right-3 top-3 z-10 flex gap-1">
        <button aria-label="Zoom in" className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface/90 text-ink-2 hover:text-ink" onClick={() => setView((v) => ({ ...v, k: Math.min(3, v.k * 1.25) }))}><Plus className="h-4 w-4" /></button>
        <button aria-label="Zoom out" className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface/90 text-ink-2 hover:text-ink" onClick={() => setView((v) => ({ ...v, k: Math.max(0.4, v.k / 1.25) }))}><Minus className="h-4 w-4" /></button>
        <button aria-label="Reset view" className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface/90 text-ink-2 hover:text-ink" onClick={() => setView({ k: 1, x: 0, y: 0 })}><Maximize2 className="h-4 w-4" /></button>
      </div>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-none select-none rounded-2xl bg-[radial-gradient(circle_at_50%_45%,var(--color-surface),var(--color-surface-2))]" role="img"
        aria-label={`Network of ${nodes.filter((n) => n.type === 'person').length} people and ${nodes.filter((n) => n.type === 'group').length} groups`}
        onWheel={(e) => { const f = e.deltaY < 0 ? 1.1 : 1 / 1.1; setView((v) => ({ ...v, k: Math.min(3, Math.max(0.4, v.k * f)) })); }}
        onPointerDown={(e) => { if ((e.target as Element).closest('[data-node]')) return; drag.current = { panX: view.x, panY: view.y, sx: e.clientX, sy: e.clientY, moved: false }; (e.currentTarget as Element).setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => {
          const d = drag.current; if (!d) return;
          if (d.id) { const p = sim.current.get(d.id)!; const q = toSvg(e.clientX, e.clientY); p.x = q.x; p.y = q.y; d.moved = true; setTick((t) => t + 1); }
          else { const r = svgRef.current!.getBoundingClientRect(); setView((v) => ({ ...v, x: d.panX! + ((e.clientX - d.sx) / r.width) * W, y: d.panY! + ((e.clientY - d.sy) / r.height) * H })); }
        }}
        onPointerUp={() => { const d = drag.current; if (d?.id) { const p = sim.current.get(d.id); if (p) p.fixed = false; if (!d.moved) { const n = nodes.find((x) => x.id === d.id); if (n?.href) router.push(n.href); } else kick(); } drag.current = null; }}>
        <defs>
          <filter id="nshadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="3" floodOpacity="0.18" /></filter>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {visibleEdges.map((e, i) => {
            const a = sim.current.get(e.a), b = sim.current.get(e.b); if (!a || !b) return null;
            const on = !active || (active.has(e.a) && active.has(e.b));
            const stroke = e.kind === 'member' ? 'var(--border-strong)' : e.kind === 'collab' ? 'var(--accent)' : 'var(--ochre)';
            const width = e.kind === 'member' ? 1 : 1 + (e.w / maxW) * 4;
            if (e.kind === 'request') {
              const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.18, my = (a.y + b.y) / 2 - (b.x - a.x) * 0.18;
              return <path key={i} d={`M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`} fill="none" stroke={stroke} strokeWidth={width} strokeDasharray="6 5" opacity={on ? 0.85 : 0.08} className="transition-opacity"><title>{e.label}</title></path>;
            }
            return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={width} opacity={on ? (e.kind === 'member' ? 0.55 : 0.6) : 0.06} className="transition-opacity" />;
          })}
          {nodes.map((n) => {
            const p = sim.current.get(n.id); if (!p) return null;
            const on = !active || active.has(n.id);
            const r = n.type === 'group' ? 26 + Math.min(14, (n.weight ?? 0) * 0.8) : 7 + Math.min(6, (n.weight ?? 0) * 0.7);
            return (
              <g key={n.id} data-node transform={`translate(${p.x} ${p.y})`} opacity={on ? 1 : 0.18} className="cursor-pointer transition-opacity" tabIndex={0} role="link" aria-label={`${n.label}${n.sub ? `, ${n.sub}` : ''}`}
                onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(n.id)} onBlur={() => setHover(null)}
                onKeyDown={(e) => { if (e.key === 'Enter' && n.href) router.push(n.href); }}
                onPointerDown={(e) => { e.stopPropagation(); drag.current = { id: n.id, sx: e.clientX, sy: e.clientY, moved: false }; p.fixed = true; (svgRef.current as Element).setPointerCapture(e.pointerId); }}>
                {n.type === 'group' ? (
                  <>
                    <circle r={r + 6} fill={n.color} opacity={hover === n.id ? 0.25 : 0.12} className="transition-opacity" />
                    <circle r={r} fill={n.color} filter="url(#nshadow)" />
                    <text textAnchor="middle" dy="0.35em" className="pointer-events-none fill-white text-[13px] font-medium">{n.label}</text>
                  </>
                ) : (
                  <>
                    <circle r={r} fill="var(--surface)" stroke={n.color} strokeWidth={2.5} filter="url(#nshadow)" />
                    {(hover === n.id || (active?.has(n.id) && hover && nodes.find((x) => x.id === hover)?.type === 'person')) && (
                      <g className="pointer-events-none">
                        <rect x={r + 4} y={-11} rx={6} width={Math.min(220, n.label.length * 6.6 + 14)} height={22} fill="var(--surface)" stroke="var(--border)" />
                        <text x={r + 11} dy="0.35em" className="fill-[var(--text)] text-[11px]">{n.label}</text>
                      </g>
                    )}
                  </>
                )}
                <title>{n.label}{n.sub ? ` — ${n.sub}` : ''}</title>
              </g>
            );
          })}
        </g>
      </svg>
      {hover && (() => {
        const n = nodes.find((x) => x.id === hover);
        if (!n) return null;
        const links = edges.filter((e) => e.kind !== 'member' && (e.a === hover || e.b === hover));
        return (
          <div className="pointer-events-none absolute bottom-3 left-3 max-w-xs rounded-xl border border-line bg-surface/95 p-3 text-xs shadow-lg backdrop-blur animate-fade-in">
            <div className="font-medium text-ink">{n.label}</div>
            {n.sub && <div className="text-muted">{n.sub}</div>}
            {links.length > 0 && <div className="mt-1 text-ink-2">{links.length} collaboration link{links.length === 1 ? '' : 's'}</div>}
          </div>
        );
      })()}
    </div>
  );
}
