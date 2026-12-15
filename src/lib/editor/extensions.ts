import type { AnyExtension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import Mention from '@tiptap/extension-mention';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import TextAlign from '@tiptap/extension-text-align';
import { Mathematics } from '@tiptap/extension-mathematics';
import { createLowlight, common } from 'lowlight';
import { CommentMark, SuggestInsert, SuggestDelete, Citation } from './marks';

export const lowlight = createLowlight(common);

/**
 * The single document schema shared by the browser editor, the collaboration server,
 * import/export and server-side rendering — so every path reads and writes the same structure.
 */
export function schemaExtensions(o: { collab?: boolean; mention?: Partial<Parameters<typeof Mention.configure>[0]> } = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      codeBlock: false,
      undoRedo: o.collab ? false : undefined,
      link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } },
      heading: { levels: [1, 2, 3, 4] },
    }),
    CodeBlockLowlight.configure({ lowlight }),
    Highlight.configure({ multicolor: false }),
    Image.configure({ inline: false, allowBase64: false }),
    Table.configure({ resizable: false }),
    TableRow, TableHeader, TableCell,
    TaskList, TaskItem.configure({ nested: true }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Mathematics.configure({ katexOptions: { throwOnError: false } }),
    Mention.configure({
      HTMLAttributes: { class: 'mention' },
      renderText: ({ node }) => `@${node.attrs.label ?? node.attrs.id}`,
      renderHTML: ({ node, options }) => ['span', { ...options.HTMLAttributes, 'data-type': 'mention', 'data-id': node.attrs.id, 'data-label': node.attrs.label }, `@${node.attrs.label ?? ''}`],
      ...(o.mention ?? {}),
    }),
    CommentMark, SuggestInsert, SuggestDelete, Citation,
  ];
}

/** Plain text of a Tiptap JSON document (for search indexing, word counts and compare). */
export function jsonToText(node: unknown): string {
  const out: string[] = [];
  const walk = (n: { type?: string; text?: string; attrs?: Record<string, unknown>; content?: unknown[] }, depth = 0) => {
    if (!n) return;
    if (n.type === 'text' && n.text) out.push(n.text);
    else if (n.type === 'mention') out.push(`@${n.attrs?.label ?? ''}`);
    else if (n.type === 'citation') out.push(`(${n.attrs?.label ?? ''})`);
    else if (n.type === 'inlineMath' || n.type === 'blockMath') out.push(String(n.attrs?.latex ?? ''));
    else if (n.type === 'hardBreak') out.push('\n');
    for (const c of n.content ?? []) walk(c as never, depth + 1);
    if (n.type && ['paragraph', 'heading', 'listItem', 'taskItem', 'blockquote', 'codeBlock', 'tableRow', 'blockMath'].includes(n.type)) out.push('\n');
    if (n.type === 'tableCell' || n.type === 'tableHeader') out.push('\t');
  };
  walk(node as never);
  return out.join('').replace(/\n{3,}/g, '\n\n').trim();
}

export function wordCount(text: string) {
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
}

/** Collect open tracked suggestions (for the review panel and approval guard). */
export function listSuggestions(node: unknown) {
  const map = new Map<string, { sid: string; type: 'insert' | 'delete'; text: string; authorName: string | null; at: string | null }>();
  const walk = (n: { type?: string; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: unknown[] }) => {
    if (n.type === 'text') for (const m of n.marks ?? []) {
      if (m.type !== 'suggestInsert' && m.type !== 'suggestDelete') continue;
      const sid = String(m.attrs?.sid);
      const e = map.get(sid) ?? { sid, type: m.type === 'suggestInsert' ? 'insert' as const : 'delete' as const, text: '', authorName: (m.attrs?.authorName as string) ?? null, at: (m.attrs?.at as string) ?? null };
      e.text += n.text ?? '';
      map.set(sid, e);
    }
    for (const c of n.content ?? []) walk(c as never);
  };
  walk(node as never);
  return [...map.values()];
}
