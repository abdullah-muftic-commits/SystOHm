import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function initials(name: string | null | undefined) {
  if (!name) return '?';
  const parts = name.replace(/^(Dr|Prof|Mr|Ms|Mrs)\.?\s+/i, '').trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function formatBytes(n: number) {
  if (!Number.isFinite(n)) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
}

export function truncate(s: string | null | undefined, n: number) {
  if (!s) return '';
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

export function slugify(s: string) {
  return s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 60);
}

export const KIND_LABEL: Record<string, string> = {
  document: 'Document', file: 'File', folder: 'Folder', channel: 'Discussion', task: 'Task', project: 'Project',
  meeting: 'Meeting', decision: 'Decision', deliverable: 'Deliverable', milestone: 'Milestone', map: 'Systems map',
  announcement: 'Announcement', collab_request: 'Collaboration request', page: 'Page', database: 'Database',
};

/** Canonical in-app URL for any resource kind (stable links go through /r/[id]). */
export function resourceHref(kind: string, id: string): string {
  switch (kind) {
    case 'document': return `/docs/${id}`;
    case 'file': return `/files/${id}`;
    case 'folder': return `/repository?folder=${id}`;
    case 'channel': return `/messages/${id}`;
    case 'task': return `/tasks/${id}`;
    case 'project': return `/projects/${id}`;
    case 'meeting': return `/meetings/${id}`;
    case 'decision': return `/decisions/${id}`;
    case 'deliverable': return `/deliverables/${id}`;
    case 'milestone': return `/deliverables/milestones/${id}`;
    case 'map': return `/maps/${id}`;
    case 'announcement': return `/announcements/${id}`;
    case 'collab_request': return `/hub/requests/${id}`;
    case 'page': return `/pages/${id}`;
    case 'database': return `/databases/${id}`;
    default: return `/r/${id}`;
  }
}

export function plural(n: number, one: string, many = one + 's') {
  return `${n} ${n === 1 ? one : many}`;
}
