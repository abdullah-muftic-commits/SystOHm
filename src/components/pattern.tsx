import { cn } from '@/lib/utils';
import { hash, motifOf, patternColors, ACTION_COLOR, type Motif, type PatternColors } from '@/lib/pattern';

/* Group patterns (see lib/pattern.ts). Decorative: the group is always named in text next to its pattern. */

const U = 24; // one tile, in drawing units
const BG = 'M0 0H24V24H0Z';
type Tile = (p: PatternColors, k: number) => React.ReactNode;

const TILES: Record<Motif, Tile> = {
  rings: ({ main, tint, shade }, k) => <><path shapeRendering="crispEdges" d={BG} fill={k % 2 ? tint : main} /><circle cx={12} cy={12} r={11} fill={k % 2 ? main : shade} /><circle cx={12} cy={12} r={7.6} fill={k % 2 ? tint : main} /><circle cx={12} cy={12} r={4.2} fill={k % 2 ? shade : tint} /></>,
  arches: ({ main, tint, shade }, k) => <><path shapeRendering="crispEdges" d={BG} fill={k % 2 ? main : tint} /><path d="M0 24a12 12 0 0 1 24 0Z" fill={k % 2 ? shade : main} /><path d="M6 24a6 6 0 0 1 12 0Z" fill={k % 2 ? tint : shade} /></>,
  waves: ({ main, tint, shade }, k) => <g transform={`rotate(${(k % 4) * 90} 12 12)`}><path shapeRendering="crispEdges" d={BG} fill={k % 3 ? tint : shade} /><path d="M0 0H24A24 24 0 0 1 0 24Z" fill={main} /><path d="M0 0H16A16 16 0 0 1 0 16Z" fill={k % 3 ? shade : tint} /><path d="M0 0H8A8 8 0 0 1 0 8Z" fill={k % 3 ? tint : main} /></g>,
  nodes: ({ main, tint, shade }, k) => <><path shapeRendering="crispEdges" d={BG} fill={k % 3 ? main : shade} /><path d={k % 2 ? 'M0 0 24 24' : 'M24 0 0 24'} stroke={tint} strokeWidth={2.2} /><circle cx={12} cy={12} r={5.2} fill={k % 3 ? tint : main} /></>,
  bars: ({ main, tint, shade }, k) => <g transform={`rotate(${(k % 2) * 90} 12 12)`}><path shapeRendering="crispEdges" d={BG} fill={tint} /><path d="M0 0H6V24H0ZM12 0H18V24H12Z" fill={k % 3 ? main : shade} /></g>,
  diamonds: ({ main, tint, shade }, k) => <><path shapeRendering="crispEdges" d={BG} fill={k % 2 ? tint : main} /><path d="M12 0 24 12 12 24 0 12Z" fill={k % 2 ? main : shade} /><path d="M12 7 17 12 12 17 7 12Z" fill={k % 2 ? shade : tint} /></>,
  leaves: ({ main, tint, shade }, k) => <g transform={`rotate(${(k % 2) * 90} 12 12)`}><path shapeRendering="crispEdges" d={BG} fill={k % 3 ? tint : shade} /><path d="M0 24V12A12 12 0 0 1 12 0H24V12A12 12 0 0 1 12 24Z" fill={main} /><path d="M4 20 20 4" stroke={k % 3 ? shade : tint} strokeWidth={1.8} /></g>,
  peaks: ({ main, tint, shade }, k) => <><path shapeRendering="crispEdges" d={BG} fill={main} /><path d="M0 24 12 0 24 24Z" fill={k % 2 ? tint : shade} /><path d="M6 24 12 12 18 24Z" fill={k % 2 ? shade : tint} /></>,
};

type Common = { code?: string | null; color?: string | null; className?: string; style?: React.CSSProperties };

/** A field of `cols` × `rows` tiles that fills its box (cropping, never stretching). */
export function Pattern({ code, color, cols, rows, seed = '', align = 'xMidYMid', className, style }: Common & { cols: number; rows: number; seed?: string; align?: string }) {
  const tile = TILES[motifOf(code)], p = patternColors(color ?? (code ? undefined : ACTION_COLOR));
  const h = hash((code ?? 'action') + seed);
  return (
    <svg aria-hidden viewBox={`0 0 ${cols * U} ${rows * U}`} preserveAspectRatio={`${align} slice`} shapeRendering="geometricPrecision" className={cn('block shrink-0', className)} style={{ background: p.main, ...style }}>
      {Array.from({ length: cols * rows }, (_, i) => {
        const x = i % cols, y = Math.floor(i / cols);
        return <g key={i} transform={`translate(${x * U} ${y * U})`}>{tile(p, hash(`${h}:${x}:${y}`) % 12)}</g>;
      })}
    </svg>
  );
}

/** The group's mark: a single tile below 32px, four tiles above. */
export function Swatch({ code, color, size = 40, seed, className }: Common & { size?: number; seed?: string }) {
  const n = size < 32 ? 1 : 2;
  return <Pattern code={code} color={color} cols={n} rows={n} seed={n === 1 ? '' : seed} className={className} style={{ width: size, height: size }} />;
}

/** One strip with every given group's pattern side by side: the Action as a whole. */
export function PatternRibbon({ groups, perGroup = 6, className }: { groups: { code: string; color: string }[]; perGroup?: number; className?: string }) {
  if (!groups.length) return null;
  return <div aria-hidden className={cn('flex overflow-hidden', className)}>{groups.map((g) => <Pattern key={g.code} code={g.code} color={g.color} cols={perGroup} rows={1} align="xMinYMid" className="h-full min-w-0 flex-1" />)}</div>;
}

/** The band at the top of a record's page, in the pattern of the group that owns it. */
export function GroupBand({ code, color, seed }: { code?: string | null; color?: string | null; seed?: string }) {
  return <div aria-hidden className="bleed -mt-6 mb-6 h-6 overflow-hidden sm:h-9 lg:-mt-8 lg:mb-8 no-print"><Pattern code={code} color={color} cols={60} rows={1} seed={seed} align="xMinYMid" className="h-full w-[1440px] min-w-full" /></div>;
}

/** The product mark: four of the group motifs, one Action. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 34 34" aria-hidden className={className}><path d="M0 17A17 17 0 0 1 17 0V17Z" fill="#D9482B" /><path d="M17 0H34V17A17 17 0 0 1 17 0Z" fill="#E5A220" /><path d="M0 17H17V34A17 17 0 0 1 0 17Z" fill="#23795A" /><circle cx={25.5} cy={25.5} r={8.5} fill="#5B4BA6" /></svg>
  );
}
