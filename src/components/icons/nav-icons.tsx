/*
 * SystOHm navigation icons.
 *
 * Drawn for this product on a 20px grid with a 1.5 stroke and round joins. Each icon carries one filled
 * "node", the dot of a systems map, which takes the `--node-color` custom property: it follows the text
 * colour by default and turns to the network teal on the active menu item. Utility icons (search, bell,
 * plus …) use the same drawing rules without the node.
 */
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = { viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const S = ({ children, className, ...p }: P) => <svg {...base} className={className ?? 'h-[18px] w-[18px]'} {...p}>{children}</svg>;
const Node = ({ cx, cy, r = 1.75 }: { cx: number; cy: number; r?: number }) => <circle cx={cx} cy={cy} r={r} stroke="none" style={{ fill: 'var(--node-color, currentColor)' }} />;

export type NavIcon = (p: P) => React.JSX.Element;

/** Home: a house whose doorway is the node. */
export const IconHome: NavIcon = (p) => <S {...p}><path d="M3.25 9.25 10 3.5l6.75 5.75V16a1 1 0 0 1-1 1H4.25a1 1 0 0 1-1-1Z" /><Node cx={10} cy={12.25} /></S>;

/** Catch up: a clock turning back to the last visit. */
export const IconCatchUp: NavIcon = (p) => <S {...p}><path d="M3.6 11.2A6.5 6.5 0 1 0 5.2 5.4" /><path d="M3.25 3.5v2.6h2.6" /><path d="M10 6.75V10l2.25 1.5" /><Node cx={10} cy={10} r={1.25} /></S>;

/** Inbox: a tray holding one item. */
export const IconInbox: NavIcon = (p) => <S {...p}><path d="M2.75 11.5 4.6 4.75a1 1 0 0 1 1-.75h8.8a1 1 0 0 1 1 .75l1.85 6.75V16a1 1 0 0 1-1 1H3.75a1 1 0 0 1-1-1Z" /><path d="M2.75 11.5H7l1 2h4l1-2h4.25" /><Node cx={10} cy={8.25} /></S>;

/** Messages: two overlapping speech shapes, a conversation. */
export const IconMessages: NavIcon = (p) => <S {...p}><path d="M4 3.75h8a1.5 1.5 0 0 1 1.5 1.5v4.5a1.5 1.5 0 0 1-1.5 1.5H8.25l-3 2.5v-2.5H4a1.5 1.5 0 0 1-1.5-1.5v-4.5A1.5 1.5 0 0 1 4 3.75Z" /><path d="M13.5 7.25H16a1.5 1.5 0 0 1 1.5 1.5v4.5a1.5 1.5 0 0 1-1.5 1.5h-1.25v2.5l-3-2.5H9.5a1.5 1.5 0 0 1-1.5-1.5v-.75" /><Node cx={8} cy={7.5} r={1.25} /></S>;

/** Cross-WG Hub: a bridge between two groups. */
export const IconHub: NavIcon = (p) => <S {...p}><circle cx={4.25} cy={13.5} r={2.25} /><path d="M5.4 11.1C6.6 6.4 13.4 6.4 14.6 11.1" /><path d="M2.75 17.25h14.5" /><Node cx={15.75} cy={13.5} r={2.25} /></S>;

/** Calendar: a sheet with one marked day. */
export const IconCalendar: NavIcon = (p) => <S {...p}><rect x={3.25} y={4.25} width={13.5} height={12.75} rx={1.75} /><path d="M3.25 8.25h13.5M7 2.75v3M13 2.75v3" /><Node cx={12.5} cy={12.5} /></S>;

/** Tasks: two ticked lines and one open task as the node. */
export const IconTasks: NavIcon = (p) => <S {...p}><path d="m2.75 5.75 1.25 1.25 2.25-2.5M2.75 10.25 4 11.5l2.25-2.5M9 5.75h8.25M9 10.25h8.25M9 14.75h5.5" /><Node cx={4.5} cy={14.75} r={1.5} /></S>;

/** Repository: a folder with a catalogue drawer. */
export const IconRepository: NavIcon = (p) => <S {...p}><path d="M2.75 5.75a1.5 1.5 0 0 1 1.5-1.5h3.25l1.75 2h6.5a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5h-11.5a1.5 1.5 0 0 1-1.5-1.5Z" /><path d="M2.75 9.25h14.5" /><Node cx={10} cy={12.75} r={1.5} /></S>;

/** Decisions: a path that forks; the chosen branch ends in the node. */
export const IconDecisions: NavIcon = (p) => <S {...p}><path d="M10 17.25V12M10 12 5.75 6.75M10 12l4.25-5.25" /><circle cx={5} cy={4.75} r={1.75} /><Node cx={15} cy={4.75} r={2} /></S>;

/** Work plan: Gantt bars over a timeline with a milestone. */
export const IconWorkPlan: NavIcon = (p) => <S {...p}><path d="M2.75 4.75h6.5M7.75 15.25h6.5M2.75 10h14.5" /><path d="m6.25 7.75 2.25 2.25-2.25 2.25L4 10Z" /><Node cx={14.25} cy={10} r={2} /></S>;

/** Systems maps: a causal loop around a central variable. */
export const IconMaps: NavIcon = (p) => <S {...p}><path d="M4.4 8.1A6 6 0 0 1 14.9 6" /><path d="M15.6 11.9A6 6 0 0 1 5.1 14" /><path d="M15.25 3.25V6.1H12.4M4.75 16.75V13.9H7.6" /><Node cx={10} cy={10} /></S>;

/** Pages: a page built from blocks. */
export const IconPages: NavIcon = (p) => <S {...p}><rect x={3.25} y={3.25} width={13.5} height={13.5} rx={1.75} /><path d="M3.25 7.75h13.5M9 7.75v9" /><Node cx={6.1} cy={12.25} r={1.4} /></S>;

/** Databases: stacked records. */
export const IconDatabases: NavIcon = (p) => <S {...p}><ellipse cx={10} cy={5} rx={6.25} ry={2.25} /><path d="M3.75 5v10c0 1.25 2.8 2.25 6.25 2.25s6.25-1 6.25-2.25V5M3.75 10c0 1.25 2.8 2.25 6.25 2.25s6.25-1 6.25-2.25" /><Node cx={13.25} cy={14.6} r={1.25} /></S>;

/** People: a member and a colleague. */
export const IconPeople: NavIcon = (p) => <S {...p}><circle cx={7.5} cy={7} r={2.75} /><path d="M2.75 16.5a4.75 4.75 0 0 1 9.5 0" /><path d="M13 11.9a4.25 4.25 0 0 1 4.25 4.6" /><Node cx={14} cy={7.5} r={2} /></S>;

/** Coordination centre: an overview sweep across the groups. */
export const IconCoordination: NavIcon = (p) => <S {...p}><circle cx={10} cy={10} r={7} /><circle cx={10} cy={10} r={3.5} /><path d="M10 10l4.95-4.95" /><Node cx={12.75} cy={13.25} r={1.25} /></S>;

/** Assistant: a note with a line of suggested text. */
export const IconAssistant: NavIcon = (p) => <S {...p}><path d="M4 3.75h12a1 1 0 0 1 1 1v8.5a1 1 0 0 1-1 1H9.25l-3.5 2.75v-2.75H4a1 1 0 0 1-1-1v-8.5a1 1 0 0 1 1-1Z" /><path d="M6.25 9h4.5" /><Node cx={13.5} cy={9} r={1.4} /></S>;

/** Public outputs: an item leaving the workspace for a public deposit. */
export const IconOutputs: NavIcon = (p) => <S {...p}><path d="M3.25 11.5v4a1.5 1.5 0 0 0 1.5 1.5h10.5a1.5 1.5 0 0 0 1.5-1.5v-4" /><path d="M10 11.75V3.5M6.75 6.75 10 3.5l3.25 3.25" /><Node cx={10} cy={14.5} r={1.25} /></S>;

/** My contributions: a signed record. */
export const IconContributions: NavIcon = (p) => <S {...p}><rect x={2.75} y={4} width={14.5} height={12} rx={1.75} /><path d="M5.5 12.5c.9-1.4 1.8-1.4 2.6 0s1.8 1.4 2.65 0" /><path d="M5.5 7.5h4" /><Node cx={14} cy={8} r={1.5} /></S>;

/** Administration: a shield with a keyhole. */
export const IconAdmin: NavIcon = (p) => <S {...p}><path d="M10 2.75 16 5.1v4.4c0 3.7-2.55 6.6-6 7.75-3.45-1.15-6-4.05-6-7.75V5.1Z" /><path d="M10 11.25v2" /><Node cx={10} cy={9.5} r={1.5} /></S>;

/** Shared with me (guests): one item shared out to two people. */
export const IconShared: NavIcon = (p) => <S {...p}><circle cx={15} cy={4.75} r={2} /><circle cx={15} cy={15.25} r={2} /><path d="m6.6 8.9 6.6-3.2M6.6 11.1l6.6 3.2" /><Node cx={4.75} cy={10} r={2.25} /></S>;

/** Settings. */
export const IconSettings: NavIcon = (p) => <S {...p}><path d="M3 6h6.5M13.5 6H17M3 14h2.5M9.5 14H17" /><circle cx={11.5} cy={6} r={2} /><circle cx={7.5} cy={14} r={2} /></S>;

/* Utility icons, same drawing rules, no node. */
export const IconSearch: NavIcon = (p) => <S {...p}><circle cx={9} cy={9} r={5.5} /><path d="m13.25 13.25 3.5 3.5" /></S>;
export const IconBell: NavIcon = (p) => <S {...p}><path d="M5 13.5V9a5 5 0 0 1 10 0v4.5l1.25 1.75H3.75Z" /><path d="M8.25 17.25a1.9 1.9 0 0 0 3.5 0" /></S>;
export const IconPlus: NavIcon = (p) => <S {...p}><path d="M10 4.25v11.5M4.25 10h11.5" /></S>;
export const IconMenu: NavIcon = (p) => <S {...p}><path d="M3.25 6h13.5M3.25 10h13.5M3.25 14h8.5" /></S>;
export const IconClose: NavIcon = (p) => <S {...p}><path d="m5 5 10 10M15 5 5 15" /></S>;
export const IconChevron: NavIcon = (p) => <S {...p}><path d="m6 8 4 4 4-4" /></S>;
export const IconExternal: NavIcon = (p) => <S {...p}><path d="M11.5 3.75h4.75V8.5M16.25 3.75 9.5 10.5M14 11.75v3a1.5 1.5 0 0 1-1.5 1.5h-7a1.5 1.5 0 0 1-1.5-1.5v-7a1.5 1.5 0 0 1 1.5-1.5h3" /></S>;
export const IconBook: NavIcon = (p) => <S {...p}><path d="M10 5.5c-1.6-1.2-3.75-1.75-6.75-1.75v11.5c3 0 5.15.55 6.75 1.75 1.6-1.2 3.75-1.75 6.75-1.75V3.75c-3 0-5.15.55-6.75 1.75ZM10 5.5v11.5" /></S>;
export const IconUser: NavIcon = (p) => <S {...p}><circle cx={10} cy={7} r={3} /><path d="M4.5 16.75a5.5 5.5 0 0 1 11 0" /></S>;
export const IconSun: NavIcon = (p) => <S {...p}><circle cx={10} cy={10} r={3.25} /><path d="M10 2.5v1.5M10 16v1.5M2.5 10H4M16 10h1.5M4.7 4.7l1.05 1.05M14.25 14.25l1.05 1.05M4.7 15.3l1.05-1.05M14.25 5.75l1.05-1.05" /></S>;
export const IconMoon: NavIcon = (p) => <S {...p}><path d="M16.25 12.1A6.75 6.75 0 0 1 7.9 3.75a6.75 6.75 0 1 0 8.35 8.35Z" /></S>;
export const IconMonitor: NavIcon = (p) => <S {...p}><rect x={2.75} y={3.75} width={14.5} height={10} rx={1.5} /><path d="M7 17h6M10 13.75V17" /></S>;
export const IconSignOut: NavIcon = (p) => <S {...p}><path d="M8 16.25H5a1.5 1.5 0 0 1-1.5-1.5v-9.5A1.5 1.5 0 0 1 5 3.75h3" /><path d="M12.75 13.5 16.25 10l-3.5-3.5M16.25 10H8" /></S>;
export const IconArchive: NavIcon = (p) => <S {...p}><rect x={2.75} y={3.5} width={14.5} height={4} rx={1} /><path d="M4 7.5v8a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-8M8 10.75h4" /></S>;

/** The product mark: a node inside a loop, drawn in the accent. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className ?? 'h-7 w-7'} aria-hidden fill="none">
      <rect x={0.5} y={0.5} width={27} height={27} rx={8} style={{ fill: 'var(--surface-2)', stroke: 'var(--border-strong)' }} />
      <path d="M8.6 12.2a5.6 5.6 0 0 1 9.9-2.2M19.4 15.8a5.6 5.6 0 0 1-9.9 2.2" style={{ stroke: 'var(--node)' }} strokeWidth={1.6} strokeLinecap="round" />
      <circle cx={14} cy={14} r={2.1} style={{ fill: 'var(--node)' }} />
    </svg>
  );
}

/** Menu entries by key, used by the sidebar, the mobile bar, page headers and the command palette. */
export const NAV_ICONS = {
  home: IconHome, catchup: IconCatchUp, inbox: IconInbox, messages: IconMessages, hub: IconHub, calendar: IconCalendar,
  tasks: IconTasks, repository: IconRepository, decisions: IconDecisions, deliverables: IconWorkPlan, maps: IconMaps,
  pages: IconPages, databases: IconDatabases, directory: IconPeople, coordination: IconCoordination, assistant: IconAssistant,
  outputs: IconOutputs, contributions: IconContributions, admin: IconAdmin, guest: IconShared, settings: IconSettings,
} satisfies Record<string, NavIcon>;
