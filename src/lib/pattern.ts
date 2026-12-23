/**
 * Geometric patterns that identify a Working Group.
 *
 * Everything is derived from two things a group already has, its code and its colour, so a group added in
 * Administration gets a pattern without any setup. The motif comes from the code (WG1 is always rings, WG2 always
 * arches …); a seed, usually a record's id, only changes how the tiles alternate, so two documents of one group look
 * related but not identical. Pure functions: safe on the server and in the browser, and stable between the two.
 */
export const MOTIFS = ['rings', 'arches', 'waves', 'nodes', 'bars', 'diamonds', 'leaves', 'peaks'] as const;
export type Motif = (typeof MOTIFS)[number];
export type PatternColors = { main: string; tint: string; shade: string };

/** Items that belong to the whole Action rather than to one group. */
export const ACTION_COLOR = '#4A5366';

export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function motifOf(code: string | null | undefined): Motif {
  if (!code) return 'diamonds';
  const c = code.toUpperCase().split(/[\s·,(]/)[0]; // labels such as "WG1 · Lead" keep their group's motif
  const wg = /^WG(\d+)$/.exec(c);
  if (wg) return MOTIFS[(Number(wg[1]) - 1) % 6];
  if (c === 'MC') return 'peaks';
  if (c === 'YRI') return 'leaves';
  if (c === 'ACTION') return 'diamonds';
  return MOTIFS[hash(c) % MOTIFS.length];
}

const parse = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex) ?? /^#?([0-9a-f]{6})$/i.exec(ACTION_COLOR)!;
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const toHex = (c: number[]) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
const luminance = (c: number[]) => {
  const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The group's colour, a pale tint of it, and a shade dark enough for white text (at least 8:1, whatever colour was chosen). */
export function patternColors(color: string | null | undefined): PatternColors {
  const base = parse(color ?? ACTION_COLOR);
  let shade = mix(base, [0, 0, 0], 0.35);
  for (let i = 0; i < 24 && 1.05 / (luminance(shade) + 0.05) < 8; i++) shade = mix(shade, [0, 0, 0], 0.12);
  return { main: toHex(base), tint: toHex(mix(base, [255, 255, 255], 0.66)), shade: toHex(shade) };
}
