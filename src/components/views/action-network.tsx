import Link from 'next/link';

/*
 * The Action as a network: Working Groups around the Management Committee, with the open cross-group
 * requests the viewer is allowed to see drawn as curves between them. Everything comes from the database;
 * a group is drawn larger when the viewer belongs to it. Server-rendered SVG, no client JavaScript.
 */

export type NetGroup = { slug: string; code: string; name: string; color: string; kind: string; mine: boolean };
export type NetLink = { id: string; from: string; to: string; title: string; due: string | null };

const W = 720, H = 440, CX = W / 2, CY = H / 2 - 4;
const short = (g: NetGroup) => (g.kind === 'wg' ? g.name.split(/[&,]/)[0].trim() : g.name);
const fmtDue = (d: string | null) => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : null);

export function ActionNetwork({ groups, links }: { groups: NetGroup[]; links: NetLink[] }) {
  const hub = groups.find((g) => g.kind === 'committee') ?? null;
  const ring = groups.filter((g) => g !== hub);
  const pos = new Map<string, [number, number]>();
  if (hub) pos.set(hub.code, [CX, CY]);
  ring.forEach((g, i) => {
    // Start at the upper left and go clockwise, so WG1 reads first.
    const a = -Math.PI * 0.82 + (i / ring.length) * Math.PI * 2;
    pos.set(g.code, [CX + Math.cos(a) * 250, CY + Math.sin(a) * 140]);
  });
  const radius = (g: NetGroup) => (g.mine ? 32 : g === hub ? 28 : 25);
  const byCode = new Map(groups.map((g) => [g.code, g]));
  const drawn = links.filter((l) => pos.has(l.from) && pos.has(l.to) && l.from !== l.to);

  return (
    <figure className="relative h-full min-h-[320px] w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" role="group" aria-labelledby="net-cap">
        {/* Oversight: each Working Group reports to the Management Committee. */}
        {hub && ring.filter((g) => g.kind === 'wg').map((g) => {
          const [x, y] = pos.get(g.code)!;
          return <line key={'o' + g.code} x1={CX} y1={CY} x2={x} y2={y} strokeDasharray="2 6" strokeLinecap="round" style={{ stroke: 'var(--border-strong)' }} strokeWidth={1.25} />;
        })}
        {/* Open requests between groups. */}
        {drawn.map((l, i) => {
          const [x1, y1] = pos.get(l.from)!, [x2, y2] = pos.get(l.to)!;
          const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
          // Bow every request away from the centre so it never runs through the committee or the labels.
          const bend = 70 + (i % 3) * 18;
          let nx = -(y2 - y1), ny = x2 - x1;
          const len = Math.hypot(nx, ny) || 1;
          if (nx * (mx - CX) + ny * (my - CY) < 0) { nx = -nx; ny = -ny; }
          const qx = mx + (nx / len) * bend, qy = my + (ny / len) * bend;
          const lx = (mx + qx) / 2, ly = (my + qy) / 2;
          const title = l.title.length > 28 ? l.title.slice(0, 27) + '…' : l.title;
          const tw = Math.max(title.length, 12) * 6.9 + 28;
          return (
            <Link key={l.id + l.to} href={`/hub/requests/${l.id}`} className="group/l outline-none">
              <path d={`M${x1} ${y1} Q${qx} ${qy} ${x2} ${y2}`} fill="none" strokeWidth={1.75} strokeLinecap="round" style={{ stroke: 'var(--node)' }} />
              <circle cx={x2} cy={y2} r={radius(byCode.get(l.to)!) + 5} fill="none" strokeWidth={1} style={{ stroke: 'var(--node)' }} opacity={0.35} />
              <rect x={lx - tw / 2} y={ly - 22} width={tw} height={44} rx={10} strokeWidth={1} className="transition-[stroke] group-hover/l:[stroke:var(--node)]" style={{ fill: 'var(--surface)', stroke: 'color-mix(in oklab, var(--node) 45%, var(--border))' }} />
              <text x={lx - tw / 2 + 14} y={ly - 3} fontSize={13} style={{ fill: 'var(--text)' }}>{title}</text>
              <text x={lx - tw / 2 + 14} y={ly + 13} fontSize={11.5} className="font-mono" style={{ fill: 'var(--node)' }}>{l.from} → {l.to}{l.due ? ` · due ${fmtDue(l.due)}` : ''}</text>
            </Link>
          );
        })}
        {/* Groups. */}
        {groups.map((g) => {
          const [x, y] = pos.get(g.code)!;
          const r = radius(g);
          return (
            <Link key={g.code} href={`/wg/${g.slug}`} className="group/n outline-none">
              {g.mine && <circle cx={x} cy={y} r={r + 9} fill="none" strokeWidth={1} style={{ stroke: g.color }} opacity={0.4} />}
              <circle cx={x} cy={y} r={r} strokeWidth={1.5} className="transition-[stroke-width] group-hover/n:[stroke-width:2.5] group-focus-visible/n:[stroke-width:3]" style={{ fill: 'var(--surface)', stroke: g.color }} />
              <text x={x} y={y + 5} textAnchor="middle" fontSize={14} className="font-mono" style={{ fill: 'var(--text)' }}>{g.code}</text>
              <text x={x} y={y + r + 22} textAnchor="middle" fontSize={13} style={{ fill: 'var(--muted)' }}>{short(g).length > 28 ? short(g).slice(0, 27) + '…' : short(g)}</text>
            </Link>
          );
        })}
      </svg>
      <figcaption id="net-cap" className="sr-only">
        The Action’s groups: {groups.map((g) => `${g.code} ${g.name}`).join('; ')}.
        {drawn.length ? ` Open requests between groups: ${drawn.map((l) => `${l.from} to ${l.to}, ${l.title}`).join('; ')}.` : ' No open requests between groups.'}
      </figcaption>
      <div aria-hidden className="pointer-events-none absolute bottom-3 left-4 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-muted">
        <span className="flex items-center gap-2"><span className="h-0.5 w-5 rounded-full bg-node" />Open request</span>
        {hub && <span className="flex items-center gap-2"><span className="w-5 border-t border-dashed border-line-strong" />Reports to the {hub.code}</span>}
        <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full border border-muted" />Larger ring: your group</span>
      </div>
    </figure>
  );
}
