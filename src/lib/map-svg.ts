import { SECTOR_COLORS, type MapSnapshot } from './map-model';

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = (c?: string, d = '#6B8BA4') => (c && /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : d);

function size(n: MapSnapshot['nodes'][number]) {
  if (n.type === 'frame') return { w: n.width ?? 300, h: n.height ?? 200 };
  if (n.type === 'loop') return { w: 56, h: 56 };
  if (n.type === 'stakeholder') return { w: 150, h: 64 };
  if (n.type === 'note') return { w: 170, h: 90 };
  return { w: Math.max(120, Math.min(240, (n.data?.label?.length ?? 8) * 7.2 + 32)), h: 46 };
}

function wrap(text: string, max: number) {
  const words = text.split(/\s+/); const lines: string[] = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > max) { if (cur) lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}

/** Renders a map snapshot as a standalone SVG (export, print and thumbnails). All text is escaped. */
export function mapToSvg(s: MapSnapshot, o: { title?: string; padding?: number; background?: string } = {}) {
  const pad = o.padding ?? 40;
  const nodes = s.nodes ?? [], edges = s.edges ?? [];
  if (!nodes.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><rect width="400" height="240" fill="${o.background ?? '#FBF7F1'}"/><text x="200" y="125" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#9A8F80">Empty map</text></svg>`;
  const box = new Map(nodes.map((n) => { const { w, h } = size(n); return [n.id, { x: n.position.x, y: n.position.y, w, h }]; }));
  const xs = [...box.values()].flatMap((b) => [b.x, b.x + b.w]), ys = [...box.values()].flatMap((b) => [b.y, b.y + b.h]);
  const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad - (o.title ? 30 : 0), W = Math.max(...xs) - minX + pad, H = Math.max(...ys) - minY + pad;
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${W} ${H}" font-family="Inter, system-ui, sans-serif">`,
    `<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#5c5348"/></marker></defs>`,
    `<rect x="${minX}" y="${minY}" width="${W}" height="${H}" fill="${o.background ?? '#FBF7F1'}"/>`];
  if (o.title) out.push(`<text x="${minX + pad}" y="${minY + pad}" font-size="20" font-weight="600" fill="#2a241e">${esc(o.title)}</text>`);
  for (const n of nodes.filter((n) => n.type === 'frame')) {
    const b = box.get(n.id)!; const c = col(n.data?.color);
    out.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="14" fill="${c}" fill-opacity="0.08" stroke="${c}" stroke-opacity="0.5" stroke-dasharray="6 4"/>`,
      `<text x="${b.x + 14}" y="${b.y + 24}" font-size="13" font-weight="600" fill="${c}">${esc(n.data?.label)}</text>`);
  }
  for (const e of edges) {
    const a = box.get(e.source), b = box.get(e.target); if (!a || !b) continue;
    const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    // stop at the target box edge
    const t = Math.min(Math.abs((b.w / 2 + 6) / (dx || 1e-6)), Math.abs((b.h / 2 + 6) / (dy || 1e-6)));
    const ex = bx - dx * Math.min(t, 0.9), ey = by - dy * Math.min(t, 0.9);
    const mx = (ax + ex) / 2 - (dy / len) * 30, my = (ay + ey) / 2 + (dx / len) * 30;
    const neg = e.data?.polarity === '-';
    out.push(`<path d="M${ax},${ay} Q${mx},${my} ${ex},${ey}" fill="none" stroke="${neg ? '#B4536B' : '#5c5348'}" stroke-width="${1.2 + (e.data?.strength ?? 1) * 0.6}" marker-end="url(#arr)"/>`);
    const lx = (ax + 2 * mx + ex) / 4, ly = (ay + 2 * my + ey) / 4;
    const label = e.data?.polarity ? e.data.polarity.replace('-', '−') : e.data?.label;
    if (label) out.push(`<circle cx="${lx}" cy="${ly}" r="${e.data?.polarity ? 10 : 0}" fill="#fff" stroke="${neg ? '#B4536B' : '#5c5348'}"/><text x="${lx}" y="${ly + 4}" text-anchor="middle" font-size="12" font-weight="700" fill="${neg ? '#B4536B' : '#2a241e'}">${esc(label)}</text>`);
    if (e.data?.delay) out.push(`<text x="${lx + 14}" y="${ly - 8}" font-size="13" font-weight="700" fill="#5c5348">||</text>`);
  }
  for (const n of nodes.filter((n) => n.type !== 'frame')) {
    const b = box.get(n.id)!;
    if (n.type === 'loop') {
      const c = n.data?.loopType === 'balancing' ? '#3F6E8C' : '#C8643B';
      out.push(`<circle cx="${b.x + 28}" cy="${b.y + 28}" r="26" fill="#fff" stroke="${c}" stroke-width="2"/><text x="${b.x + 28}" y="${b.y + 33}" text-anchor="middle" font-size="16" font-weight="700" fill="${c}">${esc(n.data?.label || (n.data?.loopType === 'balancing' ? 'B' : 'R'))}</text>`);
      continue;
    }
    const c = n.type === 'stakeholder' ? SECTOR_COLORS[n.data?.sector ?? 'other'] : col(n.data?.color, '#C8643B');
    const fill = n.type === 'note' ? '#FFF4D6' : '#FFFFFF';
    out.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${n.type === 'stakeholder' ? 32 : 10}" fill="${fill}" stroke="${c}" stroke-width="2"/>`);
    const lines = wrap(n.data?.label ?? '', n.type === 'note' ? 24 : 30);
    lines.forEach((l, i) => out.push(`<text x="${b.x + b.w / 2}" y="${b.y + b.h / 2 + 4 + (i - (lines.length - 1) / 2) * 15}" text-anchor="middle" font-size="13" fill="#2a241e">${esc(l)}</text>`));
  }
  out.push('</svg>');
  return out.join('');
}
