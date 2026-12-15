'use client';
import '@xyflow/react/dist/style.css';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import {
  ReactFlow, ReactFlowProvider, Background, BackgroundVariant, Controls, MiniMap, Handle, Position, BaseEdge, EdgeLabelRenderer, getBezierPath, MarkerType, ConnectionMode, NodeResizer,
  useReactFlow, type Node, type Edge, type NodeChangeset, type EdgeChangeset, type Connection, type NodeProps, type EdgeProps,
} from '@xyflow/react';
import { Circle, StickyNote, Users, RefreshCw, Frame, Undo2, Redo2, Download, History, Upload, Trash, Wifi, WifiOff, Lock, Link as LinkIcon, MousePointerClick, X } from 'lucide-react';
import { SECTOR_COLORS, type MapNode, type MapEdge, type MapSnapshot } from '@/lib/map-model';
import { saveMapVersion, restoreMapVersion, importMapJson } from '@/app/(app)/maps/actions';
import { Avatar, Input, Select, Textarea, btn } from '@/components/ui';
import { useToast, Dialog, Tip } from '@/components/ui-client';
import { cn } from '@/lib/utils';

type Props = { id: string; title: string; docName: string; token: string; wsUrl: string; canEdit: boolean; locked: boolean; initial: MapSnapshot;
  user: { id: string; name: string }; versions: { id: string; name: string | null; createdAt: string; byName: string | null }[] };
type Peer = { clientId: number; name: string; color: string; id: string };

const PALETTE = ['#C8643B', '#B98A23', '#5E8C4A', '#2F6B5E', '#3F6E8C', '#7A5A9A', '#B4536B', '#5c5348'];
const PEER_COLORS = ['#C8643B', '#3F6E8C', '#7A5A9A', '#5E8C4A', '#B4536B', '#B98A23'];
const uid = () => Math.random().toString(36).slice(2, 10);

/* ---------------- node renderers ---------------- */
const handles = (
  <>
    {([['t', Position.Top], ['r', Position.Right], ['b', Position.Bottom], ['l', Position.Left]] as const).map(([k, p]) => (
      <Handle key={k} id={k} type="source" position={p} className="!h-2.5 !w-2.5 !border-2 !border-surface !bg-ink-2 opacity-0 transition group-hover:opacity-100" />
    ))}
  </>
);

const VariableNode = memo(function VariableNode({ data, selected }: NodeProps<Node<MapNode['data']>>) {
  const c = data.color ?? '#C8643B';
  return (
    <div className={cn('group relative min-w-[120px] max-w-[240px] rounded-xl border-2 bg-surface px-4 py-2.5 text-center text-[13px] font-medium leading-snug text-ink shadow-sm transition-shadow', selected && 'shadow-lg')}
      style={{ borderColor: c, boxShadow: selected ? `0 0 0 4px color-mix(in oklab, ${c} 22%, transparent)` : undefined }}>
      {handles}
      {data.label || <span className="text-muted">Untitled</span>}
      {data.link && <LinkIcon className="absolute -right-1.5 -top-1.5 h-4 w-4 rounded-full bg-surface p-0.5 text-muted" />}
    </div>
  );
});
const StakeholderNode = memo(function StakeholderNode({ data, selected }: NodeProps<Node<MapNode['data']>>) {
  const c = SECTOR_COLORS[data.sector ?? 'other'];
  return (
    <div className={cn('group relative flex min-w-[150px] items-center gap-2 rounded-full border-2 bg-surface py-2 pl-2 pr-4 text-[13px] font-medium text-ink shadow-sm', selected && 'shadow-lg')} style={{ borderColor: c }}>
      {handles}
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white" style={{ background: c }}><Users className="h-4 w-4" /></span>
      <span className="leading-tight">{data.label || 'Stakeholder'}<span className="block text-[10px] font-normal capitalize text-muted">{data.sector ?? 'other'}</span></span>
    </div>
  );
});
const LoopNode = memo(function LoopNode({ data, selected }: NodeProps<Node<MapNode['data']>>) {
  const bal = data.loopType === 'balancing';
  const c = bal ? '#3F6E8C' : '#C8643B';
  return (
    <div className={cn('group relative grid h-14 w-14 place-items-center rounded-full border-2 bg-surface font-display text-lg font-bold shadow-sm', selected && 'shadow-lg')} style={{ borderColor: c, color: c }} title={data.description}>
      <RefreshCw className={cn('absolute inset-1 h-[calc(100%-8px)] w-[calc(100%-8px)] opacity-15', bal ? '' : 'animate-[spin_12s_linear_infinite] motion-reduce:animate-none')} />
      <span className="relative">{data.label || (bal ? 'B' : 'R')}</span>
    </div>
  );
});
const NoteNode = memo(function NoteNode({ data, selected }: NodeProps<Node<MapNode['data']>>) {
  return (
    <div className={cn('group relative w-[170px] -rotate-1 rounded-md bg-[#FFF1C9] p-3 text-[12.5px] leading-snug text-[#4a3f2c] shadow-[0_6px_14px_-6px_rgb(0_0_0/0.35)] transition hover:rotate-0 dark:bg-[#5b4a22] dark:text-[#f5e9c8]', selected && 'ring-2 ring-ochre')}>
      {handles}
      <div className="whitespace-pre-wrap">{data.label || 'Note'}</div>
    </div>
  );
});
const FrameNode = memo(function FrameNode({ data, selected }: NodeProps<Node<MapNode['data']>>) {
  const c = data.color ?? '#6B8BA4';
  return (
    <>
      <NodeResizer isVisible={selected} minWidth={160} minHeight={100} color={c} />
      <div className="h-full w-full rounded-2xl border-2 border-dashed p-3" style={{ borderColor: `color-mix(in oklab, ${c} 55%, transparent)`, background: `color-mix(in oklab, ${c} 7%, transparent)` }}>
        <div className="text-[13px] font-semibold" style={{ color: c }}>{data.label}</div>
      </div>
    </>
  );
});
const nodeTypes = { variable: VariableNode, stakeholder: StakeholderNode, loop: LoopNode, note: NoteNode, frame: FrameNode };

/* ---------------- edge renderer ---------------- */
function CausalEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected, markerEnd }: EdgeProps<Edge<NonNullable<MapEdge['data']>>>) {
  const [path, lx, ly] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, curvature: 0.35 });
  const neg = data?.polarity === '-';
  const stroke = neg ? 'var(--color-danger)' : 'var(--text-2)';
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={{ stroke, strokeWidth: (selected ? 1.5 : 1) + (data?.strength ?? 1) * 0.7, strokeDasharray: data?.label && !data?.polarity ? undefined : undefined }} />
      <EdgeLabelRenderer>
        <div className="nodrag nopan pointer-events-auto absolute flex items-center gap-1" style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}>
          {data?.polarity && <span className={cn('grid h-5 w-5 place-items-center rounded-full border bg-surface text-[12px] font-bold shadow-sm', neg ? 'border-danger text-danger' : 'border-ink-2 text-ink')}>{neg ? '−' : '+'}</span>}
          {data?.delay && <span className="font-mono text-[13px] font-bold text-ink-2" title="Delay">||</span>}
          {data?.label && <span className="rounded-md bg-surface/90 px-1.5 text-[11px] text-ink-2 shadow-sm">{data.label}</span>}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
const edgeTypes = { causal: CausalEdge, relation: CausalEdge };

/* ---------------- Yjs binding ---------------- */
function toFlowNode(n: MapNode): Node {
  return { id: n.id, type: n.type, position: n.position, data: n.data, ...(n.type === 'frame' ? { style: { width: n.width ?? 300, height: n.height ?? 200 }, zIndex: -1 } : {}), ...(n.width && n.type === 'frame' ? { width: n.width, height: n.height } : {}) };
}
function toFlowEdge(e: MapEdge): Edge {
  return { id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? undefined, targetHandle: e.targetHandle ?? undefined, type: e.type ?? 'causal', data: e.data ?? {},
    markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: e.data?.polarity === '-' ? 'var(--color-danger)' : 'var(--text-2)' } };
}

export function MapEditor(p: Props) {
  const [collab, setCollab] = useState<{ ydoc: Y.Doc; provider: HocuspocusProvider } | null>(null);
  useEffect(() => {
    const ydoc = new Y.Doc();
    const provider = new HocuspocusProvider({ url: p.wsUrl, name: p.docName, document: ydoc, token: p.token });
    setCollab({ ydoc, provider });
    return () => { provider.destroy(); ydoc.destroy(); };
  }, [p.wsUrl, p.docName, p.token]);
  if (!collab) return <div className="h-[calc(100dvh-13rem)] min-h-[520px] animate-pulse rounded-2xl border border-line bg-surface-2" />;
  return <ReactFlowProvider><Inner {...p} ydoc={collab.ydoc} provider={collab.provider} /></ReactFlowProvider>;
}

function Inner({ ydoc, provider, ...p }: Props & { ydoc: Y.Doc; provider: HocuspocusProvider }) {
  const router = useRouter();
  const toast = useToast();
  const rf = useReactFlow();
  const yNodes = useMemo(() => ydoc.getMap<MapNode>('nodes'), [ydoc]);
  const yEdges = useMemo(() => ydoc.getMap<MapEdge>('edges'), [ydoc]);
  const undo = useMemo(() => new Y.UndoManager([yNodes, yEdges], { trackedOrigins: new Set(['local']) }), [yNodes, yEdges]);
  const [nodes, setNodes] = useState<Node[]>(() => p.initial.nodes.map(toFlowNode));
  const [edges, setEdges] = useState<Edge[]>(() => p.initial.edges.map(toFlowEdge));
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [synced, setSynced] = useState(false);
  const [readonlyScope, setReadonlyScope] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [sel, setSel] = useState<{ kind: 'node' | 'edge'; id: string } | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const editable = p.canEdit && !p.locked && !readonlyScope && !failed;
  const selectedIds = useRef(new Set<string>());

  // Remote → local
  useEffect(() => {
    const sync = () => {
      setNodes((cur) => {
        const byId = new Map(cur.map((n) => [n.id, n]));
        return [...yNodes.values()].map((n) => ({ ...toFlowNode(n), selected: selectedIds.current.has(n.id), dragging: byId.get(n.id)?.dragging }))
          .sort((a, b) => (a.type === 'frame' ? -1 : 0) - (b.type === 'frame' ? -1 : 0));
      });
      setEdges([...yEdges.values()].map((e) => ({ ...toFlowEdge(e), selected: selectedIds.current.has(e.id) })));
    };
    yNodes.observe(sync); yEdges.observe(sync);
    const onStatus = ({ status }: { status: string }) => setStatus(status as 'connecting');
    const onSynced = () => { setSynced(true); setReadonlyScope(provider.authorizedScope === 'readonly'); sync(); };
    const onFail = ({ reason }: { reason: string }) => {
      if (reason === 'stale') { router.refresh(); return; }
      setFailed(reason || 'Access was refused.');
      if (/no longer have access|session has ended/i.test(reason ?? '')) router.refresh();
    };
    // See doc-editor: re-authenticate when the server closes the document after a permission change.
    const onClose = () => { setTimeout(() => { void provider.authenticate(); }, 250); };
    provider.on('status', onStatus); provider.on('synced', onSynced); provider.on('authenticationFailed', onFail); provider.on('close', onClose);
    if (provider.isSynced) onSynced();
    const onStack = () => { setCanUndo(undo.undoStack.length > 0); setCanRedo(undo.redoStack.length > 0); };
    undo.on('stack-item-added', onStack); undo.on('stack-item-popped', onStack);
    return () => { yNodes.unobserve(sync); yEdges.unobserve(sync); provider.off('status', onStatus); provider.off('synced', onSynced); provider.off('authenticationFailed', onFail); provider.off('close', onClose); undo.off('stack-item-added', onStack); undo.off('stack-item-popped', onStack); };
  }, [yNodes, yEdges, provider, router, undo]);

  // Presence
  useEffect(() => {
    const aw = provider.awareness; if (!aw) return;
    const color = PEER_COLORS[Math.abs([...p.user.id].reduce((a, c) => a + c.charCodeAt(0), 0)) % PEER_COLORS.length];
    aw.setLocalStateField('user', { name: p.user.name, color, id: p.user.id });
    const update = () => { const l: Peer[] = []; aw.getStates().forEach((s, cid) => { if (s.user && cid !== aw.clientID) l.push({ clientId: cid, ...(s.user as Omit<Peer, 'clientId'>) }); }); setPeers(l); };
    aw.on('change', update); update();
    return () => { aw.off('change', update); };
  }, [provider, p.user.id, p.user.name]);

  const tx = useCallback((fn: () => void) => ydoc.transact(fn, 'local'), [ydoc]);
  const patchNode = useCallback((id: string, patch: Partial<MapNode> | ((n: MapNode) => MapNode)) => tx(() => {
    const cur = yNodes.get(id); if (!cur) return;
    yNodes.set(id, typeof patch === 'function' ? patch(cur) : { ...cur, ...patch, data: { ...cur.data, ...(patch.data ?? {}) } });
  }), [tx, yNodes]);
  const patchEdge = useCallback((id: string, data: Partial<NonNullable<MapEdge['data']>>, extra: Partial<MapEdge> = {}) => tx(() => {
    const cur = yEdges.get(id); if (!cur) return; yEdges.set(id, { ...cur, ...extra, data: { ...(cur.data ?? {}), ...data } });
  }), [tx, yEdges]);

  const onNodesChange = useCallback((set: NodeChangeset<Node>) => {
    const changes = set.toArray();
    setNodes((ns) => set.applyTo(ns));
    for (const c of changes) {
      if (c.type === 'select') { if (c.selected) selectedIds.current.add(c.id); else selectedIds.current.delete(c.id); }
    }
    if (!editable) return;
    tx(() => {
      for (const c of changes) {
        if (c.type === 'position' && c.position) { const cur = yNodes.get(c.id); if (cur) yNodes.set(c.id, { ...cur, position: { x: Math.round(c.position.x), y: Math.round(c.position.y) } }); }
        if (c.type === 'dimensions' && c.dimensions && c.resizing) { const cur = yNodes.get(c.id); if (cur?.type === 'frame') yNodes.set(c.id, { ...cur, width: Math.round(c.dimensions.width), height: Math.round(c.dimensions.height) }); }
        if (c.type === 'remove') { yNodes.delete(c.id); for (const [eid, e] of yEdges) if (e.source === c.id || e.target === c.id) yEdges.delete(eid); }
      }
    });
  }, [editable, tx, yNodes, yEdges]);
  const onEdgesChange = useCallback((set: EdgeChangeset<Edge>) => {
    const changes = set.toArray().filter((c) => c.type === 'select' || c.type === 'remove');
    setEdges((es) => es.map((e) => { const c = changes.find((x) => x.type === 'select' && x.id === e.id) as { selected: boolean } | undefined; return c ? { ...e, selected: c.selected } : e; }));
    for (const c of changes) if (c.type === 'select') { if (c.selected) selectedIds.current.add(c.id); else selectedIds.current.delete(c.id); }
    if (!editable) return;
    tx(() => { for (const c of changes) if (c.type === 'remove') yEdges.delete(c.id); });
  }, [editable, tx, yEdges]);
  const onConnect = useCallback((c: Connection) => {
    if (!editable || !c.source || !c.target || c.source === c.target) return;
    const id = `e${uid()}`;
    const causal = [c.source, c.target].every((n) => ['variable', 'loop'].includes(yNodes.get(n)?.type ?? ''));
    tx(() => yEdges.set(id, { id, source: c.source!, target: c.target!, sourceHandle: c.sourceHandle, targetHandle: c.targetHandle, type: causal ? 'causal' : 'relation', data: causal ? { polarity: '+' } : {} }));
    setSel({ kind: 'edge', id });
  }, [editable, tx, yEdges, yNodes]);

  const add = useCallback((type: MapNode['type'], at?: { x: number; y: number }) => {
    if (!editable) return;
    const box = document.querySelector('.react-flow')?.getBoundingClientRect();
    const pos = at ?? rf.screenToFlowPosition({ x: (box?.left ?? 0) + (box?.width ?? 800) / 2 + (Math.random() - 0.5) * 60, y: (box?.top ?? 0) + (box?.height ?? 600) / 2 + (Math.random() - 0.5) * 60 });
    const id = `n${uid()}`;
    const data: MapNode['data'] = type === 'variable' ? { label: 'New variable', color: PALETTE[yNodes.size % PALETTE.length] } : type === 'stakeholder' ? { label: 'New stakeholder', sector: 'other' }
      : type === 'loop' ? { label: '', loopType: 'reinforcing' } : type === 'note' ? { label: 'Note' } : { label: 'Group', color: '#6B8BA4' };
    tx(() => yNodes.set(id, { id, type, position: { x: Math.round(pos.x), y: Math.round(pos.y) }, data, ...(type === 'frame' ? { width: 340, height: 220 } : {}) }));
    selectedIds.current = new Set([id]);
    setSel({ kind: 'node', id });
  }, [editable, rf, tx, yNodes]);

  const snapshot = useCallback((): MapSnapshot => ({ nodes: [...yNodes.values()], edges: [...yEdges.values()] }), [yNodes, yEdges]);
  const download = (format: 'svg' | 'json') => { window.location.href = `/api/maps/${p.id}/export?format=${format}`; };
  /** PNG at twice the drawing's size, rendered in the browser from the server's SVG. */
  const downloadPng = async () => {
    const svg = await (await fetch(`/api/maps/${p.id}/export?format=svg&inline=1`)).text();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.naturalWidth * 2; c.height = img.naturalHeight * 2;
      const g = c.getContext('2d')!; g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${p.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'map'}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }, 'image/png');
    };
    img.src = url;
  };

  const selNode = sel?.kind === 'node' ? nodes.find((n) => n.id === sel.id) : null;
  const selEdge = sel?.kind === 'edge' ? edges.find((e) => e.id === sel.id) : null;

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) undo.redo(); else undo.undo(); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); undo.redo(); }
      if (!editable || e.metaKey || e.ctrlKey || e.altKey) return;
      const map: Record<string, MapNode['type']> = { v: 'variable', s: 'stakeholder', l: 'loop', n: 'note', f: 'frame' };
      if (map[e.key]) { e.preventDefault(); add(map[e.key]); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [undo, editable, add]);

  const tools: [MapNode['type'], string, React.ReactNode, string][] = [
    ['variable', 'Variable', <span key="v" className="h-3.5 w-5 rounded-[5px] border-2 border-current" />, 'V'], ['stakeholder', 'Stakeholder', <Users key="s" className="h-4 w-4" />, 'S'],
    ['loop', 'Loop marker', <RefreshCw key="l" className="h-4 w-4" />, 'L'], ['note', 'Note', <StickyNote key="n" className="h-4 w-4" />, 'N'], ['frame', 'Group frame', <Frame key="f" className="h-4 w-4" />, 'F'],
  ];

  return (
    <div className="relative">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {editable && (
          <div className="flex items-center gap-0.5 rounded-xl border border-line bg-surface p-1 shadow-sm" role="toolbar" aria-label="Add to map">
            {tools.map(([t, l, icon, key]) => (
              <Tip key={t} content={<>{l} <span className="opacity-60">({key})</span></>}>
                <button onClick={() => add(t)} className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-2 transition hover:bg-surface-2 hover:text-ink" aria-label={`Add ${l.toLowerCase()}`}>{icon}<span className="hidden xl:inline">{l}</span></button>
              </Tip>
            ))}
            <span className="mx-1 h-5 w-px bg-line" />
            <Tip content="Undo (Ctrl+Z)"><button onClick={() => undo.undo()} disabled={!canUndo} className="grid h-8 w-8 place-items-center rounded-lg text-ink-2 hover:bg-surface-2 disabled:opacity-30" aria-label="Undo"><Undo2 className="h-4 w-4" /></button></Tip>
            <Tip content="Redo (Ctrl+Shift+Z)"><button onClick={() => undo.redo()} disabled={!canRedo} className="grid h-8 w-8 place-items-center rounded-lg text-ink-2 hover:bg-surface-2 disabled:opacity-30" aria-label="Redo"><Redo2 className="h-4 w-4" /></button></Tip>
          </div>
        )}
        {!editable && <span className="inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-3 py-1.5 text-xs text-muted"><Lock className="h-3.5 w-3.5" />{p.locked ? 'Locked after approval' : 'View only'}</span>}
        <div className="ml-auto flex items-center gap-2">
          <div className="flex -space-x-1.5">{peers.slice(0, 5).map((x) => <span key={x.clientId} title={`${x.name} is here`} className="rounded-full ring-2" style={{ ['--tw-ring-color' as string]: x.color }}><Avatar id={x.id} name={x.name} size={26} /></span>)}</div>
          <span className={cn('inline-flex items-center gap-1 text-xs', status === 'connected' ? 'text-success' : 'text-muted')} aria-live="polite">
            {status === 'connected' ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}{status === 'connected' ? (synced ? 'Live' : 'Syncing…') : status === 'connecting' ? 'Connecting…' : 'Offline — changes will sync'}
          </span>
          <Versions id={p.id} canEdit={editable} versions={p.versions} snapshot={snapshot} />
          {editable && <ImportJson id={p.id} />}
          <div className="flex rounded-lg border border-line">
            <button onClick={() => download('svg')} className="flex h-8 items-center gap-1 px-2.5 text-xs text-ink-2 hover:bg-surface-2" title="Download as SVG image"><Download className="h-3.5 w-3.5" />SVG</button>
            <button onClick={() => void downloadPng()} className="h-8 border-l border-line px-2.5 text-xs text-ink-2 hover:bg-surface-2" title="Download as PNG image">PNG</button>
            <a href={`/api/maps/${p.id}/export?format=print`} target="_blank" rel="noopener" className="flex h-8 items-center border-l border-line px-2.5 text-xs text-ink-2 hover:bg-surface-2" title="Print or save as PDF">PDF</a>
            <button onClick={() => download('json')} className="h-8 border-l border-line px-2.5 text-xs text-ink-2 hover:bg-surface-2" title="Download the map data (JSON) to re-import later">JSON</button>
          </div>
        </div>
      </div>
      {failed && <div className="mb-3 rounded-xl bg-danger-soft px-4 py-2 text-sm text-danger">{failed}</div>}

      <div className="relative h-[calc(100dvh-14rem)] min-h-[520px] overflow-hidden rounded-2xl border border-line bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklab,var(--color-accent)_6%,var(--color-surface)),var(--color-surface))] shadow-sm">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
          connectionMode={ConnectionMode.Loose} fitView fitViewOptions={{ padding: 0.25, maxZoom: 1.2 }} minZoom={0.15} maxZoom={2.5}
          nodesDraggable={editable} nodesConnectable={editable} elementsSelectable deleteKeyCode={editable ? ['Backspace', 'Delete'] : null}
          onNodeClick={(_, n) => setSel({ kind: 'node', id: n.id })} onEdgeClick={(_, e) => setSel({ kind: 'edge', id: e.id })} onPaneClick={() => setSel(null)}
          onDoubleClick={(e) => { if (!editable || (e.target as HTMLElement).closest('.react-flow__node,.react-flow__edge')) return; add('variable', rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })); }}
          zoomOnDoubleClick={false} defaultEdgeOptions={{ type: 'causal' }} proOptions={{ hideAttribution: true }} aria-label={`Systems map: ${p.title}`}>
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.3} color="var(--border-strong)" />
          <Controls showInteractive={false} className="!rounded-xl !border !border-line !shadow-sm" />
          <MiniMap pannable zoomable className="!rounded-xl !border !border-line !bg-surface" nodeColor={(n) => (n.data as MapNode['data'])?.color ?? SECTOR_COLORS[(n.data as MapNode['data'])?.sector ?? 'other']} maskColor="color-mix(in oklab, var(--bg) 70%, transparent)" />
        </ReactFlow>
        {nodes.length === 0 && synced && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="text-center animate-fade-in"><MousePointerClick className="mx-auto h-8 w-8 text-muted" /><p className="mt-2 text-sm text-ink-2">{editable ? 'Double-click anywhere to add a variable, or use the toolbar.' : 'This map is empty.'}</p>
              {editable && <p className="text-xs text-muted">Drag from a node&apos;s edge to another node to draw a causal link.</p>}</div>
          </div>
        )}
        {(selNode || selEdge) && (
          <aside className="absolute right-3 top-3 z-10 w-72 rounded-2xl border border-line bg-surface/95 p-4 shadow-xl backdrop-blur animate-[slide-in-right_0.2s_ease-out]" aria-label="Selected item">
            <div className="mb-3 flex items-center justify-between"><span className="text-xs font-semibold uppercase tracking-wider text-muted">{selNode ? selNode.type : 'Link'}</span>
              <button onClick={() => setSel(null)} className="rounded p-1 text-muted hover:bg-surface-2" aria-label="Close"><X className="h-4 w-4" /></button></div>
            {selNode && <NodeInspector key={selNode.id} node={selNode} editable={editable} onChange={(d) => patchNode(selNode.id, { data: d } as Partial<MapNode>)} onDelete={() => { tx(() => { yNodes.delete(selNode.id); for (const [eid, e] of yEdges) if (e.source === selNode.id || e.target === selNode.id) yEdges.delete(eid); }); setSel(null); }} />}
            {selEdge && <EdgeInspector key={selEdge.id} edge={selEdge} editable={editable} onChange={(d) => patchEdge(selEdge.id, d)} onReverse={() => patchEdge(selEdge.id, {}, { source: selEdge.target, target: selEdge.source, sourceHandle: selEdge.targetHandle, targetHandle: selEdge.sourceHandle })} onDelete={() => { tx(() => yEdges.delete(selEdge.id)); setSel(null); }} />}
          </aside>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">Changes are saved automatically and shared live. Shortcuts: V variable · S stakeholder · L loop · N note · F frame · Delete removes the selection · Ctrl+Z undo.</p>
    </div>
  );
}

function NodeInspector({ node, editable, onChange, onDelete }: { node: Node; editable: boolean; onChange: (d: Partial<MapNode['data']>) => void; onDelete: () => void }) {
  const d = node.data as MapNode['data'];
  const [label, setLabel] = useState(d.label ?? '');
  const [desc, setDesc] = useState(d.description ?? '');
  const [link, setLink] = useState(d.link ?? '');
  const safeLink = /^(https?:\/\/|\/(?!\/))/i.test(link) ? link : null;
  return (
    <div className="space-y-3 text-sm">
      <label className="block"><span className="mb-1 block text-xs text-muted">Label</span>
        {node.type === 'note' ? <Textarea value={label} disabled={!editable} onChange={(e) => setLabel(e.target.value)} onBlur={() => onChange({ label })} className="min-h-20" autoFocus />
          : <Input value={label} disabled={!editable} onChange={(e) => setLabel(e.target.value)} onBlur={() => onChange({ label })} onKeyDown={(e) => e.key === 'Enter' && onChange({ label })} autoFocus />}
      </label>
      {node.type !== 'note' && node.type !== 'frame' && (
        <label className="block"><span className="mb-1 block text-xs text-muted">Description / evidence</span><Textarea value={desc} disabled={!editable} onChange={(e) => setDesc(e.target.value)} onBlur={() => onChange({ description: desc })} className="min-h-16" /></label>
      )}
      {(node.type === 'variable' || node.type === 'frame') && (
        <div><span className="mb-1 block text-xs text-muted">Colour</span><div className="flex flex-wrap gap-1.5">{PALETTE.map((c) => (
          <button key={c} disabled={!editable} onClick={() => onChange({ color: c })} aria-label={`Colour ${c}`} className={cn('h-6 w-6 rounded-full transition', d.color === c && 'ring-2 ring-offset-2 ring-offset-surface')} style={{ background: c, ['--tw-ring-color' as string]: c }} />))}</div></div>
      )}
      {node.type === 'loop' && <label className="block"><span className="mb-1 block text-xs text-muted">Loop type</span><Select value={d.loopType ?? 'reinforcing'} disabled={!editable} onChange={(e) => onChange({ loopType: e.target.value as 'reinforcing' })}><option value="reinforcing">Reinforcing (R)</option><option value="balancing">Balancing (B)</option></Select></label>}
      {node.type === 'stakeholder' && <label className="block"><span className="mb-1 block text-xs text-muted">Sector</span><Select value={d.sector ?? 'other'} disabled={!editable} onChange={(e) => onChange({ sector: e.target.value as 'human' })}><option value="human">Human health</option><option value="animal">Animal health</option><option value="environment">Environment</option><option value="other">Other / cross-sector</option></Select></label>}
      {node.type !== 'frame' && (
        <label className="block"><span className="mb-1 block text-xs text-muted">Link to evidence (URL or platform link)</span>
          <Input value={link} disabled={!editable} placeholder="https://… or /docs/…" onChange={(e) => setLink(e.target.value)} onBlur={() => onChange({ link: link || undefined })} />
          {safeLink && <a href={safeLink} target={safeLink.startsWith('/') ? undefined : '_blank'} rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"><LinkIcon className="h-3 w-3" />Open link</a>}
        </label>
      )}
      {editable && <button onClick={onDelete} className={btn('danger-ghost', 'sm', 'w-full justify-center')}><Trash className="h-4 w-4" />Delete</button>}
    </div>
  );
}

function EdgeInspector({ edge, editable, onChange, onReverse, onDelete }: { edge: Edge; editable: boolean; onChange: (d: Partial<NonNullable<MapEdge['data']>>) => void; onReverse: () => void; onDelete: () => void }) {
  const d = (edge.data ?? {}) as NonNullable<MapEdge['data']>;
  const [label, setLabel] = useState(d.label ?? '');
  return (
    <div className="space-y-3 text-sm">
      <div><span className="mb-1 block text-xs text-muted">Polarity</span>
        <div className="grid grid-cols-3 gap-1.5">{([['+', 'Same direction'], ['-', 'Opposite'], ['', 'None']] as const).map(([v, l]) => (
          <button key={l} disabled={!editable} onClick={() => onChange({ polarity: v })} className={cn('rounded-lg border px-2 py-1.5 text-xs transition', (d.polarity ?? '') === v ? 'border-primary bg-primary-soft font-medium text-ink' : 'border-line text-ink-2 hover:border-line-strong')}>
            <span className="block text-base font-bold">{v === '-' ? '−' : v || '·'}</span>{l}</button>))}</div>
      </div>
      <label className="flex items-center gap-2 text-ink-2"><input type="checkbox" checked={!!d.delay} disabled={!editable} onChange={(e) => onChange({ delay: e.target.checked })} />Delay (effect takes time)</label>
      <label className="block"><span className="mb-1 block text-xs text-muted">Strength</span><Select value={String(d.strength ?? 1)} disabled={!editable} onChange={(e) => onChange({ strength: Number(e.target.value) as 1 })}><option value="1">Weak</option><option value="2">Moderate</option><option value="3">Strong</option></Select></label>
      <label className="block"><span className="mb-1 block text-xs text-muted">Label (optional)</span><Input value={label} disabled={!editable} onChange={(e) => setLabel(e.target.value)} onBlur={() => onChange({ label: label || undefined })} placeholder="e.g. funds, informs" /></label>
      {editable && <div className="flex gap-2"><button onClick={onReverse} className={btn('secondary', 'sm', 'flex-1 justify-center')}>Reverse</button><button onClick={onDelete} className={btn('danger-ghost', 'sm', 'flex-1 justify-center')}><Trash className="h-4 w-4" />Delete</button></div>}
    </div>
  );
}

function Versions({ id, canEdit, versions, snapshot }: { id: string; canEdit: boolean; versions: Props['versions']; snapshot: () => MapSnapshot }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Versions" description="Name a version to keep a snapshot you can return to. Restoring keeps the current state as a version too."
      trigger={<button className="flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs text-ink-2 hover:bg-surface-2"><History className="h-3.5 w-3.5" />Versions</button>}>
      {canEdit && (
        <form className="mb-4 flex gap-2" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await saveMapVersion(id, name, snapshot()); setBusy(false); if (r.ok) { toast('success', 'Version saved'); setName(''); router.refresh(); } else toast('error', r.error); }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. After workshop 1" aria-label="Version name" />
          <button disabled={busy} className={btn('primary', 'sm')}>Save version</button>
        </form>
      )}
      <ul className="max-h-80 divide-y divide-line overflow-auto rounded-xl border border-line">
        {versions.length === 0 && <li className="p-3 text-sm text-muted">No saved versions yet.</li>}
        {versions.map((v) => (
          <li key={v.id} className="flex items-center gap-2 px-3 py-2 text-sm">
            <span className="flex-1"><span className="block text-ink">{v.name ?? 'Unnamed version'}</span><span className="text-xs text-muted">{new Date(v.createdAt).toLocaleString()} · {v.byName}</span></span>
            {canEdit && <button className={btn('ghost', 'xs')} onClick={async () => { if (!confirm('Replace the current map with this version for everyone?')) return; const r = await restoreMapVersion(id, v.id); if (r.ok) { toast('success', 'Version restored'); setOpen(false); router.refresh(); } else toast('error', r.error); }}>Restore</button>}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

function ImportJson({ id }: { id: string }) {
  const toast = useToast();
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept="application/json,.json" className="hidden" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
        if (!confirm('Replace this map with the imported file? The current state is kept as a version.')) return;
        const r = await importMapJson(id, await f.text());
        if (r.ok) { toast('success', 'Map imported'); router.refresh(); } else toast('error', r.error);
      }} />
      <Tip content="Import a map exported as JSON"><button onClick={() => ref.current?.click()} className="grid h-8 w-8 place-items-center rounded-lg border border-line text-ink-2 hover:bg-surface-2" aria-label="Import JSON"><Upload className="h-3.5 w-3.5" /></button></Tip>
    </>
  );
}
