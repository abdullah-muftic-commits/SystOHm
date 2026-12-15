'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';

export type DMGroup = { id: string; code: string; name: string; color: string; slug: string };
export type DMItem = { id: string; kind: 'project' | 'deliverable'; title: string; code: string | null; groupId: string | null; extraGroups: string[]; status: string; due: string | null; late: boolean };
export type DMLink = { fromId: string; toId: string; kind: string; status: string; note: string | null };
export type DMRequest = { fromGroup: string; toGroup: string; open: number; total: number };

type Pos = { x: number; y: number; w: number; h: number };
const LANE_X = { group: 40, project: 390, deliverable: 740 };
const NODE_W = { group: 200, project: 250, deliverable: 250 };

/**
 * Lane layout of Working Groups → projects → deliverables. Hovering or focusing a node highlights
 * everything connected to it; dependency edges are drawn on top in warm colours by status.
 * A list of the same relationships follows the drawing for screen-reader users.
 */
export function DependencyMap({ groups, items, links, requests }: { groups: DMGroup[]; items: DMItem[]; links: DMLink[]; requests: DMRequest[] }) {
  const router = useRouter();
  const [focus, setFocus] = useState<string | null>(null);
  const [showReq, setShowReq] = useState(true);
  const projects = items.filter((i) => i.kind === 'project');
  const deliverables = items.filter((i) => i.kind === 'deliverable');
  const rowH = 64;
  const rows = Math.max(groups.length, projects.length, deliverables.length, 3);
  const H = 60 + rows * rowH + 20;
  const W = 1030;

  const pos = useMemo(() => {
    const m = new Map<string, Pos>();
    const place = (list: { id: string }[], x: number, w: number) => {
      const off = 60 + ((rows - list.length) * rowH) / 2;
      list.forEach((n, i) => m.set(n.id, { x, y: off + i * rowH, w, h: 46 }));
    };
    place(groups, LANE_X.group, NODE_W.group);
    // Sort projects/deliverables by their group's order to reduce crossings.
    const order = new Map(groups.map((g, i) => [g.id, i]));
    const byGroup = (a: DMItem, b: DMItem) => (order.get(a.groupId ?? '') ?? 99) - (order.get(b.groupId ?? '') ?? 99);
    place([...projects].sort(byGroup), LANE_X.project, NODE_W.project);
    place([...deliverables].sort(byGroup), LANE_X.deliverable, NODE_W.deliverable);
    return m;
  }, [groups, projects, deliverables, rows]);

  type Edge = { a: string; b: string; kind: 'owner' | 'shared' | 'contributes' | 'dependency' | 'link' | 'request'; status?: string; label?: string; weight?: number };
  const edges = useMemo(() => {
    const e: Edge[] = [];
    for (const it of items) {
      if (it.groupId && pos.has(it.groupId)) e.push({ a: it.groupId, b: it.id, kind: 'owner' });
      for (const g of it.extraGroups) if (g !== it.groupId && pos.has(g)) e.push({ a: g, b: it.id, kind: 'shared' });
    }
    for (const l of links) if (pos.has(l.fromId) && pos.has(l.toId)) e.push({ a: l.fromId, b: l.toId, kind: l.kind === 'dependency' ? 'dependency' : l.kind === 'contributes' ? 'contributes' : 'link', status: l.status, label: l.note ?? undefined });
    for (const r of requests) if (pos.has(r.fromGroup) && pos.has(r.toGroup)) e.push({ a: r.fromGroup, b: r.toGroup, kind: 'request', status: r.open ? 'open' : 'closed', weight: r.total, label: `${r.open} open of ${r.total}` });
    return e;
  }, [items, links, requests, pos]);

  const connected = useMemo(() => {
    if (!focus) return null;
    // Two hops, so a group lights up its projects and what those projects feed into.
    let s = new Set([focus]);
    for (let hop = 0; hop < 2; hop++) {
      const next = new Set(s);
      for (const e of edges) { if (s.has(e.a)) next.add(e.b); if (s.has(e.b)) next.add(e.a); }
      s = next;
    }
    return s;
  }, [focus, edges]);

  const path = (e: Edge) => {
    const a = pos.get(e.a)!, b = pos.get(e.b)!;
    if (e.kind === 'request') {
      // Arc on the left of the group lane.
      const y1 = a.y + a.h / 2, y2 = b.y + b.h / 2, x = a.x;
      const bend = 18 + Math.abs(y2 - y1) * 0.35;
      return `M ${x} ${y1} C ${x - bend} ${y1}, ${x - bend} ${y2}, ${x} ${y2}`;
    }
    const sameLane = Math.abs(a.x - b.x) < 5;
    if (sameLane) {
      const y1 = a.y + a.h / 2, y2 = b.y + b.h / 2, x = a.x + a.w;
      const bend = 24 + Math.abs(y2 - y1) * 0.3;
      return `M ${x} ${y1} C ${x + bend} ${y1}, ${x + bend} ${y2}, ${x} ${y2}`;
    }
    const [l, r] = a.x < b.x ? [a, b] : [b, a];
    const x1 = l.x + l.w, y1 = l.y + l.h / 2, x2 = r.x, y2 = r.y + r.h / 2, mx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
  };
  const stroke = (e: Edge) => {
    if (e.kind === 'dependency') return e.status === 'blocked' ? 'var(--danger)' : e.status === 'resolved' ? 'var(--success)' : 'var(--accent)';
    if (e.kind === 'request') return e.status === 'open' ? 'var(--ochre)' : 'var(--border-strong)';
    if (e.kind === 'contributes') return 'var(--primary)';
    return 'var(--border-strong)';
  };
  const lit = (id: string) => !connected || connected.has(id);
  const edgeLit = (e: Edge) => !connected || (connected.has(e.a) && connected.has(e.b));
  const label = (id: string) => groups.find((g) => g.id === id)?.code ?? items.find((i) => i.id === id)?.title ?? '';
  const visible = edges.filter((e) => showReq || e.kind !== 'request');

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
        <Legend color="var(--border-strong)" label="Leads / owns" />
        <Legend color="var(--border-strong)" dashed label="Shared with" />
        <Legend color="var(--primary)" label="Contributes to" />
        <Legend color="var(--accent)" label="Depends on (open)" arrow />
        <Legend color="var(--danger)" label="Blocked" arrow />
        <label className="ml-auto flex cursor-pointer items-center gap-2"><input type="checkbox" checked={showReq} onChange={(e) => setShowReq(e.target.checked)} className="accent-[var(--ochre)]" />
          <Legend color="var(--ochre)" label="Cross-WG requests" /></label>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-[radial-gradient(circle_at_1px_1px,color-mix(in_oklab,var(--text)_7%,transparent)_1px,transparent_0)] [background-size:18px_18px]">
        <svg viewBox={`-30 0 ${W + 30} ${H}`} className="block w-full min-w-[860px]" role="img" aria-label="Dependency map of Working Groups, projects and deliverables" onMouseLeave={() => setFocus(null)}>
          <defs>
            {['accent', 'danger', 'success', 'primary'].map((c) => (
              <marker key={c} id={`dm-arrow-${c}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill={`var(--${c})`} /></marker>
            ))}
          </defs>
          {(['Working groups', 'Projects', 'Deliverables'] as const).map((t, i) => (
            <text key={t} x={[LANE_X.group, LANE_X.project, LANE_X.deliverable][i]} y={30} className="fill-[var(--muted)] text-[11px] font-semibold uppercase tracking-[0.12em]">{t}</text>
          ))}
          <g>
            {visible.map((e, i) => {
              const c = stroke(e);
              const marker = e.kind === 'dependency' ? `url(#dm-arrow-${e.status === 'blocked' ? 'danger' : e.status === 'resolved' ? 'success' : 'accent'})` : undefined;
              return (
                <path key={i} d={path(e)} fill="none" stroke={c} markerEnd={marker}
                  strokeWidth={e.kind === 'dependency' ? 2.2 : e.kind === 'request' ? Math.min(1.5 + (e.weight ?? 1), 5) : 1.5}
                  strokeDasharray={e.kind === 'shared' ? '5 4' : e.kind === 'link' ? '2 4' : undefined}
                  className={cn('transition-opacity duration-200', e.kind === 'dependency' && e.status !== 'resolved' && 'dm-flow')}
                  opacity={edgeLit(e) ? (e.kind === 'owner' || e.kind === 'shared' ? 0.75 : 0.95) : 0.08}>
                  <title>{`${label(e.a)} → ${label(e.b)}${e.label ? ` — ${e.label}` : ''}`}</title>
                </path>
              );
            })}
          </g>
          {groups.map((g) => {
            const p = pos.get(g.id)!;
            return (
              <g key={g.id} transform={`translate(${p.x} ${p.y})`} opacity={lit(g.id) ? 1 : 0.25} className="cursor-pointer outline-none transition-opacity duration-200" tabIndex={0} role="link"
                aria-label={`${g.code} ${g.name}`} onMouseEnter={() => setFocus(g.id)} onFocus={() => setFocus(g.id)} onBlur={() => setFocus(null)}
                onClick={() => router.push(`/wg/${g.slug}`)} onKeyDown={(e) => { if (e.key === 'Enter') router.push(`/wg/${g.slug}`); }}>
                <rect width={p.w} height={p.h} rx={14} fill={`color-mix(in oklab, ${g.color} 14%, var(--surface))`} stroke={g.color} strokeWidth={focus === g.id ? 2.5 : 1.5} />
                <rect x={10} y={12} width={38} height={22} rx={6} fill={g.color} />
                <text x={29} y={27} textAnchor="middle" className="fill-white text-[11px] font-bold">{g.code}</text>
                <text x={58} y={28} className="fill-[var(--text)] text-[12px] font-medium">{clip(g.name, 20)}</text>
              </g>
            );
          })}
          {items.map((it) => {
            const p = pos.get(it.id);
            if (!p) return null;
            const g = groups.find((x) => x.id === it.groupId);
            const href = it.kind === 'project' ? `/projects/${it.id}` : `/deliverables/${it.id}`;
            return (
              <g key={it.id} transform={`translate(${p.x} ${p.y})`} opacity={lit(it.id) ? 1 : 0.25} className="cursor-pointer outline-none transition-opacity duration-200" tabIndex={0} role="link"
                aria-label={`${it.kind} ${it.title}`} onMouseEnter={() => setFocus(it.id)} onFocus={() => setFocus(it.id)} onBlur={() => setFocus(null)}
                onClick={() => router.push(href)} onKeyDown={(e) => { if (e.key === 'Enter') router.push(href); }}>
                <rect width={p.w} height={p.h} rx={it.kind === 'project' ? 12 : 4} fill="var(--surface)" stroke={it.late ? 'var(--danger)' : focus === it.id ? 'var(--text-2)' : 'var(--border-strong)'} strokeWidth={focus === it.id || it.late ? 2 : 1} />
                <rect width={4} height={p.h} rx={2} fill={g?.color ?? 'var(--muted)'} />
                <text x={14} y={19} className="fill-[var(--text)] text-[12px] font-medium">{clip(it.code ? `${it.code} · ${it.title}` : it.title, 34)}</text>
                <text x={14} y={35} className={cn('text-[10.5px]', it.late ? 'fill-[var(--danger)]' : 'fill-[var(--muted)]')}>
                  {[g?.code, it.extraGroups.length ? `+${it.extraGroups.filter((x) => x !== it.groupId).length} groups` : null, it.due ? `${it.late ? 'Overdue · ' : 'Due '}${new Date(it.due).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' })}` : null].filter(Boolean).join(' · ')}
                </text>
                <title>{it.title}</title>
              </g>
            );
          })}
        </svg>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs text-muted hover:text-ink">Show these relationships as a list</summary>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">
          {edges.filter((e) => e.kind !== 'owner').map((e, i) => (
            <li key={i} className="text-xs text-ink-2"><span className="font-medium">{label(e.a)}</span> {({ shared: 'is shared with', contributes: 'contributes to', dependency: `depends on (${e.status})`, link: 'is linked to', request: 'asked', owner: 'leads' } as Record<string, string>)[e.kind]} <span className="font-medium">{label(e.b)}</span>{e.label ? ` — ${e.label}` : ''}</li>
          ))}
          {items.map((it) => { const g = groups.find((x) => x.id === it.groupId); return g ? <li key={it.id} className="text-xs text-ink-2"><span className="font-medium">{g.code}</span> leads <Link href={it.kind === 'project' ? `/projects/${it.id}` : `/deliverables/${it.id}`} className="text-primary hover:underline">{it.title}</Link></li> : null; })}
        </ul>
      </details>
    </div>
  );
}

function clip(s: string, n: number) { return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function Legend({ color, label, dashed, arrow }: { color: string; label: string; dashed?: boolean; arrow?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <svg width="26" height="8" aria-hidden><line x1="1" y1="4" x2={arrow ? 19 : 25} y2="4" stroke={color} strokeWidth="2" strokeDasharray={dashed ? '4 3' : undefined} />{arrow && <path d="M18 0 L25 4 L18 8 z" fill={color} />}</svg>{label}
    </span>
  );
}
