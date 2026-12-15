/** Shared (client + server) model for systems-thinking maps. Stored in Yjs maps 'nodes' and 'edges' and snapshotted as JSON. */
export type MapNode = {
  id: string; type: 'variable' | 'stakeholder' | 'loop' | 'note' | 'frame';
  position: { x: number; y: number }; width?: number; height?: number;
  data: { label: string; description?: string; color?: string; loopType?: 'reinforcing' | 'balancing'; sector?: 'human' | 'animal' | 'environment' | 'other'; link?: string;
    influence?: number; interest?: number };
};
export type MapEdge = { id: string; source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null; type?: 'causal' | 'relation';
  data?: { polarity?: '+' | '-' | ''; delay?: boolean; label?: string; strength?: 1 | 2 | 3 } };
export type MapSnapshot = { nodes: MapNode[]; edges: MapEdge[] };

export const MAP_TYPES: Record<string, { label: string; hint: string }> = {
  causal_loop: { label: 'Causal loop diagram', hint: 'Variables, causal links with + / − polarity, delays and feedback loops' },
  stakeholder: { label: 'Stakeholder map', hint: 'Actors by sector, with their influence and interest' },
  concept: { label: 'Concept map', hint: 'Ideas and labelled relationships' },
  system: { label: 'System map', hint: 'Components and boundaries of a system' },
  framework: { label: 'Framework', hint: 'Structured model or conceptual framework' },
  workflow: { label: 'Workflow', hint: 'Steps and hand-overs' },
  brainstorm: { label: 'Brainstorm', hint: 'Free-form sticky notes' },
};

export const SECTOR_COLORS: Record<string, string> = { human: '#C8643B', animal: '#B98A23', environment: '#5E8C4A', other: '#6B8BA4' };

const v = (id: string, x: number, y: number, label: string, color: string, description = ''): MapNode => ({ id, type: 'variable', position: { x, y }, data: { label, color, description } });
const c = (id: string, s: string, t: string, polarity: '+' | '-' = '+', delay = false): MapEdge => ({ id, source: s, target: t, type: 'causal', data: { polarity, delay } });

export const MAP_TEMPLATES: Record<string, { label: string; description: string; type: string; build: () => MapSnapshot }> = {
  blank: { label: 'Blank canvas', description: 'Start from nothing.', type: 'causal_loop', build: () => ({ nodes: [], edges: [] }) },
  loop: {
    label: 'Reinforcing & balancing loops', description: 'A small causal loop diagram to adapt.', type: 'causal_loop',
    build: () => ({
      nodes: [v('a', 80, 80, 'Variable A', '#C8643B'), v('b', 420, 80, 'Variable B', '#B98A23'), v('c', 420, 320, 'Variable C', '#5E8C4A'), v('d', 80, 320, 'Variable D', '#3F6E8C'),
        { id: 'r1', type: 'loop', position: { x: 270, y: 215 }, data: { label: 'R1', loopType: 'reinforcing', description: 'Describe the reinforcing loop' } }],
      edges: [c('e1', 'a', 'b'), c('e2', 'b', 'c'), c('e3', 'c', 'd', '+', true), c('e4', 'd', 'a')],
    }),
  },
  one_health: {
    label: 'One Health triad', description: 'Human, animal and environmental sectors with shared drivers.', type: 'system',
    build: () => ({
      nodes: [
        { id: 'h', type: 'stakeholder', position: { x: 300, y: 40 }, data: { label: 'Human health', sector: 'human' } },
        { id: 'an', type: 'stakeholder', position: { x: 60, y: 380 }, data: { label: 'Animal health', sector: 'animal' } },
        { id: 'en', type: 'stakeholder', position: { x: 560, y: 380 }, data: { label: 'Environmental health', sector: 'environment' } },
        { id: 'issue', type: 'variable', position: { x: 300, y: 250 }, data: { label: 'Shared issue (e.g. AMR, zoonoses)', color: '#1F5A52' } },
      ],
      edges: [{ id: 'x1', source: 'issue', target: 'h', type: 'relation', data: { label: 'affects' } }, { id: 'x2', source: 'issue', target: 'an', type: 'relation', data: { label: 'affects' } },
        { id: 'x3', source: 'issue', target: 'en', type: 'relation', data: { label: 'affects' } }],
    }),
  },
  iceberg: {
    label: 'Iceberg model', description: 'Events, patterns, structures and mental models.', type: 'framework',
    build: () => ({
      nodes: ['Events — what happened?', 'Patterns — what trends recur?', 'Structures — what drives the patterns?', 'Mental models — which beliefs keep it in place?'].map((l, i) => (
        { id: `f${i}`, type: 'frame' as const, position: { x: 40 + i * 30, y: 30 + i * 150 }, width: 640 - i * 60, height: 130, data: { label: l, color: ['#6B8BA4', '#3F6E8C', '#2F6B5E', '#1F3F3A'][i] } })),
      edges: [],
    }),
  },
  stakeholders: {
    label: 'Influence × interest grid', description: 'Place actors by their influence and interest.', type: 'stakeholder',
    build: () => ({
      nodes: [
        { id: 'q1', type: 'frame', position: { x: 0, y: 0 }, width: 360, height: 260, data: { label: 'High influence · low interest — keep satisfied', color: '#B98A23' } },
        { id: 'q2', type: 'frame', position: { x: 380, y: 0 }, width: 360, height: 260, data: { label: 'High influence · high interest — manage closely', color: '#C8643B' } },
        { id: 'q3', type: 'frame', position: { x: 0, y: 280 }, width: 360, height: 260, data: { label: 'Low influence · low interest — monitor', color: '#6B8BA4' } },
        { id: 'q4', type: 'frame', position: { x: 380, y: 280 }, width: 360, height: 260, data: { label: 'Low influence · high interest — keep informed', color: '#5E8C4A' } },
      ],
      edges: [],
    }),
  },
};

export function mapText(s: MapSnapshot) {
  return s.nodes.map((n) => `${n.data?.label ?? ''} ${n.data?.description ?? ''}`).join('\n');
}
