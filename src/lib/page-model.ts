/** Shared (client + server) model for no-code pages built from blocks on a 12-column grid. */
import { z } from 'zod';

export const BLOCK_TYPES = {
  heading: { label: 'Heading', hint: 'A section title', group: 'Basic', defaultW: 12 },
  text: { label: 'Text', hint: 'Paragraphs, lists and links', group: 'Basic', defaultW: 12 },
  callout: { label: 'Callout', hint: 'Highlighted note', group: 'Basic', defaultW: 12 },
  divider: { label: 'Divider', hint: 'A horizontal line', group: 'Basic', defaultW: 12 },
  table: { label: 'Table', hint: 'Simple editable table', group: 'Basic', defaultW: 12 },
  image: { label: 'Image', hint: 'An image from the repository', group: 'Basic', defaultW: 6 },
  links: { label: 'Links', hint: 'A list of useful links', group: 'Basic', defaultW: 6 },
  announcements: { label: 'Announcements', hint: 'Latest announcements', group: 'Live data', defaultW: 6 },
  calendar: { label: 'Calendar', hint: 'Upcoming meetings and events', group: 'Live data', defaultW: 6 },
  tasks: { label: 'Task board', hint: 'Tasks by status', group: 'Live data', defaultW: 12 },
  documents: { label: 'Document list', hint: 'Recent documents and files', group: 'Live data', defaultW: 6 },
  database: { label: 'Database view', hint: 'A view of a custom database', group: 'Live data', defaultW: 12 },
  subpages: { label: 'Sub-pages', hint: 'Pages nested under this one', group: 'Live data', defaultW: 6 },
} as const;
export type BlockType = keyof typeof BLOCK_TYPES;
export const WIDTHS = [3, 4, 6, 8, 9, 12] as const;

export const COVERS: Record<string, { label: string; css: string }> = {
  terracotta: { label: 'Terracotta', css: 'linear-gradient(120deg,#C8643B 0%,#E3A15B 55%,#F3D8A8 100%)' },
  ochre: { label: 'Ochre', css: 'linear-gradient(120deg,#B98A23 0%,#E8C46A 60%,#F7EBC8 100%)' },
  sage: { label: 'Sage', css: 'linear-gradient(120deg,#4F7A45 0%,#8DB37C 60%,#E3EEDA 100%)' },
  dusk: { label: 'Dusk', css: 'linear-gradient(120deg,#5B3F63 0%,#B4536B 55%,#F0B79A 100%)' },
  sea: { label: 'Sea', css: 'linear-gradient(120deg,#2F5E73 0%,#5F9AA8 55%,#DCEBE8 100%)' },
  sand: { label: 'Sand', css: 'linear-gradient(120deg,#E9DCC6 0%,#F5ECDD 100%)' },
};
export const PAGE_ICONS = ['📄', '🧭', '🌍', '🐄', '🌱', '🧪', '📊', '🗂️', '📅', '✅', '💡', '🤝', '📚', '🎓', '🔬', '🧩', '📌', '🗺️', '🏛️', '✨'];

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/);
const uuid = z.string().uuid();
const txt = (max: number) => z.string().max(max);
const safeUrl = z.string().max(1000).refine((u) => /^(https?:\/\/|mailto:|\/(?!\/))/i.test(u), 'Links must start with https://, mailto: or /');

const props = {
  heading: z.object({ text: txt(300), level: z.union([z.literal(1), z.literal(2), z.literal(3)]) }),
  text: z.object({ md: txt(40_000) }),
  callout: z.object({ md: txt(5_000), tone: z.enum(['info', 'success', 'warning', 'accent']), icon: txt(8).optional() }),
  divider: z.object({}),
  table: z.object({ rows: z.array(z.array(txt(1_000)).max(12)).max(60), header: z.boolean() }),
  image: z.object({ fileId: uuid.nullable(), caption: txt(300), fit: z.enum(['cover', 'contain']), height: z.number().int().min(80).max(900) }),
  links: z.object({ items: z.array(z.object({ label: txt(200), url: safeUrl })).max(40) }),
  announcements: z.object({ groupId: uuid.nullable(), limit: z.number().int().min(1).max(20) }),
  calendar: z.object({ groupId: uuid.nullable(), days: z.number().int().min(1).max(365), limit: z.number().int().min(1).max(30) }),
  tasks: z.object({ groupId: uuid.nullable(), projectId: uuid.nullable(), mine: z.boolean(), includeDone: z.boolean() }),
  documents: z.object({ groupId: uuid.nullable(), folderId: uuid.nullable(), limit: z.number().int().min(1).max(30), order: z.enum(['updated', 'title']) }),
  database: z.object({ databaseId: uuid.nullable(), viewId: txt(40).nullable(), limit: z.number().int().min(1).max(200) }),
  subpages: z.object({}),
} satisfies Record<BlockType, z.ZodTypeAny>;

export type BlockProps = { [K in BlockType]: z.infer<(typeof props)[K]> };
export type Block<K extends BlockType = BlockType> = { id: string; type: K; w: number; h: number | null; props: BlockProps[K] };
export type PageLayout = { blocks: Block[] };
export type PageDraft = { title: string; icon: string | null; cover: string | null; width: 'narrow' | 'normal' | 'wide'; blocks: Block[] };

const BlockSchema = z.discriminatedUnion('type', (Object.keys(props) as BlockType[]).map((t) =>
  z.object({ id, type: z.literal(t), w: z.number().int().min(1).max(12), h: z.number().int().min(40).max(1600).nullable(), props: props[t] })) as unknown as [z.ZodObject<z.ZodRawShape>, ...z.ZodObject<z.ZodRawShape>[]]);

export const DraftSchema = z.object({
  title: z.string().trim().min(1, 'Give the page a title').max(300),
  icon: z.string().max(8).nullable(),
  cover: z.string().nullable().refine((c) => c === null || c in COVERS, 'Unknown cover'),
  width: z.enum(['narrow', 'normal', 'wide']),
  blocks: z.array(BlockSchema).max(200),
});

/** Validates untrusted layout JSON so only the known block shapes are ever stored. */
export function parseDraft(raw: unknown): PageDraft {
  return DraftSchema.parse(raw) as unknown as PageDraft;
}
/** Tolerant read of stored layouts (older or partial); unknown blocks are dropped rather than breaking the page. */
export function readBlocks(raw: unknown): Block[] {
  const list = (raw as { blocks?: unknown[] } | null)?.blocks;
  if (!Array.isArray(list)) return [];
  return list.flatMap((b) => { const r = BlockSchema.safeParse(b); return r.success ? [r.data as unknown as Block] : []; });
}

export function newId() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }

export function defaultProps<K extends BlockType>(t: K, groupId: string | null): BlockProps[K] {
  const d: { [T in BlockType]: BlockProps[T] } = {
    heading: { text: 'New section', level: 2 },
    text: { md: '' },
    callout: { md: 'Something worth highlighting.', tone: 'info', icon: '💡' },
    divider: {},
    table: { rows: [['Item', 'Owner', 'Notes'], ['', '', ''], ['', '', '']], header: true },
    image: { fileId: null, caption: '', fit: 'cover', height: 280 },
    links: { items: [] },
    announcements: { groupId, limit: 4 },
    calendar: { groupId, days: 60, limit: 6 },
    tasks: { groupId, projectId: null, mine: false, includeDone: false },
    documents: { groupId, folderId: null, limit: 8, order: 'updated' },
    database: { databaseId: null, viewId: null, limit: 50 },
    subpages: {},
  };
  return structuredClone(d[t]);
}
export function makeBlock<K extends BlockType>(t: K, groupId: string | null, over: Partial<Block<K>> = {}): Block<K> {
  return { id: newId(), type: t, w: BLOCK_TYPES[t].defaultW, h: null, props: defaultProps(t, groupId), ...over };
}

/** Built-in page templates. Administrators can add more from any page (Admin → Templates). */
export const PAGE_TEMPLATES: Record<string, { label: string; description: string; icon: string; cover: string | null; build: (g: string | null) => Block[] }> = {
  blank: { label: 'Blank page', description: 'Start from an empty page.', icon: '📄', cover: null, build: () => [makeBlock('text', null)] },
  wg_home: {
    label: 'Group dashboard', description: 'Introduction, announcements, meetings, tasks and recent documents.', icon: '🧭', cover: 'terracotta',
    build: (g) => [
      makeBlock('callout', g, { props: { md: '**Welcome!** Describe what this group works on and how new members can get involved.', tone: 'accent', icon: '👋' } }),
      makeBlock('announcements', g, { w: 6 }), makeBlock('calendar', g, { w: 6 }),
      makeBlock('heading', g, { props: { text: 'Work in progress', level: 2 } }), makeBlock('tasks', g),
      makeBlock('documents', g, { w: 8 }), makeBlock('links', g, { w: 4, props: { items: [{ label: 'Work plan', url: '/deliverables' }, { label: 'Cross-WG Hub', url: '/hub' }] } }),
    ],
  },
  project_hub: {
    label: 'Project hub', description: 'Goals, key people, tasks and documents for a project.', icon: '🧪', cover: 'sea',
    build: (g) => [
      makeBlock('heading', g, { props: { text: 'Goals', level: 2 } }),
      makeBlock('text', g, { props: { md: '- Goal one\n- Goal two\n- Goal three' } }),
      makeBlock('table', g, { props: { rows: [['Role', 'Person', 'Contact'], ['Lead', '', ''], ['Data', '', ''], ['Writing', '', '']], header: true } }),
      makeBlock('tasks', g), makeBlock('documents', g, { w: 12 }),
    ],
  },
  resources: {
    label: 'Resource library', description: 'Curated links, documents and a reference table.', icon: '📚', cover: 'ochre',
    build: (g) => [
      makeBlock('text', g, { props: { md: 'Curated reading and tools for this group. Add links and documents below.' } }),
      makeBlock('links', g, { w: 6 }), makeBlock('documents', g, { w: 6 }),
      makeBlock('table', g, { props: { rows: [['Resource', 'Type', 'Why it matters'], ['', '', '']], header: true } }),
    ],
  },
  onboarding: {
    label: 'Onboarding guide', description: 'Steps and pointers for new members.', icon: '🎓', cover: 'sage',
    build: (g) => [
      makeBlock('callout', g, { props: { md: 'New here? Start with the steps below — it takes about 15 minutes.', tone: 'success', icon: '🌱' } }),
      makeBlock('text', g, { props: { md: '1. Complete your profile\n2. Join the group channel\n3. Read the latest announcements\n4. Pick a first task' } }),
      makeBlock('subpages', g, { w: 6 }), makeBlock('calendar', g, { w: 6 }),
    ],
  },
};

/** Plain text of a page for search indexing (titles of live-data blocks are not included: they are fetched per viewer). */
export function pageText(d: Pick<PageDraft, 'title' | 'blocks'>): string {
  const parts: string[] = [d.title];
  for (const b of d.blocks) {
    const p = b.props as Record<string, unknown>;
    if (b.type === 'heading') parts.push(String(p.text));
    if (b.type === 'text' || b.type === 'callout') parts.push(String(p.md));
    if (b.type === 'table') parts.push((p.rows as string[][]).flat().join(' '));
    if (b.type === 'links') parts.push((p.items as { label: string }[]).map((i) => i.label).join(' '));
    if (b.type === 'image') parts.push(String(p.caption));
  }
  return parts.join('\n').slice(0, 100_000);
}
