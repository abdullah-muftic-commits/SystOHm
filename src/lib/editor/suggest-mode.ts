import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Fragment, type Node as PMNode, type Mark } from '@tiptap/pm/model';

/**
 * Suggesting mode (tracked changes) for text edits.
 * Typed or pasted text is marked as a suggested insertion; deleted text is kept and marked as a
 * suggested deletion. Editors accept or reject each suggestion. Structural edits (splitting or
 * joining paragraphs, changing formatting) are not tracked — this is stated in the editor help.
 */
type SuggestUser = { id: string; name: string };
export type SuggestStorage = { enabled: boolean; user: SuggestUser };

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    suggestMode: {
      setSuggestMode: (on: boolean) => ReturnType;
      acceptSuggestion: (sid: string) => ReturnType;
      rejectSuggestion: (sid: string) => ReturnType;
      acceptAllSuggestions: () => ReturnType;
      rejectAllSuggestions: () => ReturnType;
    };
  }
  interface Storage { suggestMode: SuggestStorage }
}

const key = new PluginKey('suggestMode');
const sidNew = () => Math.random().toString(36).slice(2, 10);

function ranges(doc: PMNode, test: (m: Mark) => boolean) {
  const out: { from: number; to: number; mark: Mark }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isInline) return;
    for (const m of node.marks) if (test(m)) {
      const last = out[out.length - 1];
      if (last && last.to === pos && last.mark.eq(m)) last.to = pos + node.nodeSize;
      else out.push({ from: pos, to: pos + node.nodeSize, mark: m });
    }
  });
  return out;
}

function resolve(tr: Transaction, sid: string | null, accept: boolean) {
  const all = ranges(tr.doc, (m) => (m.type.name === 'suggestInsert' || m.type.name === 'suggestDelete') && (sid === null || m.attrs.sid === sid));
  for (const r of all.sort((a, b) => b.from - a.from)) {
    const isInsert = r.mark.type.name === 'suggestInsert';
    if (isInsert === accept) tr.removeMark(r.from, r.to, r.mark.type);
    else tr.delete(r.from, r.to);
  }
  return all.length > 0;
}

const SKIP = 'suggestModeSkip';

export const SuggestMode = Extension.create<Record<string, never>, SuggestStorage>({
  name: 'suggestMode',
  addStorage() { return { enabled: false, user: { id: '', name: '' } }; },
  addCommands() {
    const run = (sid: string | null, accept: boolean) => ({ tr, dispatch }: { tr: Transaction; dispatch?: (tr: Transaction) => void }) => {
      tr.setMeta(SKIP, true);
      const ok = resolve(tr, sid, accept);
      if (dispatch && ok) dispatch(tr);
      return ok;
    };
    return {
      setSuggestMode: (on) => () => { this.storage.enabled = on; return true; },
      acceptSuggestion: (sid) => run(sid, true),
      rejectSuggestion: (sid) => run(sid, false),
      acceptAllSuggestions: () => run(null, true),
      rejectAllSuggestions: () => run(null, false),
    };
  },
  addProseMirrorPlugins() {
    const storage = this.storage;
    // Consecutive edits within a few seconds form one suggestion with identical attributes, so they render as one span.
    let last = { sid: sidNew(), touched: 0, iso: new Date().toISOString() };
    const attrs = () => {
      const now = Date.now();
      if (now - last.touched > 4000) last = { sid: sidNew(), touched: now, iso: new Date(now).toISOString() };
      last.touched = now;
      return { sid: last.sid, author: storage.user.id, authorName: storage.user.name, at: last.iso };
    };
    const isLocal = (tr: Transaction) => tr.docChanged && !tr.getMeta(SKIP) && !tr.getMeta('y-sync$');
    const change = (a: PMNode, b: PMNode) => {
      const start = a.content.findDiffStart(b.content);
      if (start == null) return null;
      let { a: endA, b: endB } = a.content.findDiffEnd(b.content)!;
      const overlap = start - Math.min(endA, endB);
      if (overlap > 0) { endA += overlap; endB += overlap; }
      return { start, endA, endB };
    };
    const inline = (doc: PMNode, from: number, to: number) => doc.resolve(from).sameParent(doc.resolve(to)) && doc.resolve(from).parent.isTextblock;
    return [new Plugin({
      key,
      // Deleting text across paragraphs cannot be shown as a suggestion; block it rather than lose text silently.
      filterTransaction(tr, state) {
        if (!storage.enabled || !isLocal(tr)) return true;
        const c = change(state.doc, tr.doc);
        if (!c || c.endA <= c.start) return true;
        return inline(state.doc, c.start, c.endA) || !state.doc.textBetween(c.start, c.endA, '', '\ufffc');
      },
      appendTransaction(trs, oldState, newState) {
        if (!storage.enabled || !trs.some(isLocal) || trs.some((t) => t.docChanged && !isLocal(t))) return null;
        const c = change(oldState.doc, newState.doc);
        if (!c) return null;
        const { start, endA, endB } = c;
        // Structural edits (new paragraphs, joins, list changes) are applied directly and not tracked.
        if (!(endA === start || inline(oldState.doc, start, endA)) || !(endB === start || inline(newState.doc, start, endB))) return null;
        const tr = newState.tr.setMeta(SKIP, true);
        const a = attrs();
        const delType = newState.schema.marks.suggestDelete;
        if (endB > start) {
          tr.removeMark(start, endB, delType);
          tr.addMark(start, endB, newState.schema.marks.suggestInsert.create(a));
        }
        let restored = 0;
        if (endA > start) {
          const nodes: PMNode[] = [];
          oldState.doc.slice(start, endA).content.forEach(function visit(n: PMNode) {
            if (!n.isInline) { n.forEach(visit); return; }
            if (n.marks.some((m) => m.type.name === 'suggestInsert' && m.attrs.author === storage.user.id)) return; // own pending insertion: just remove it
            nodes.push(n.marks.some((m) => m.type === delType) ? n : n.mark(delType.create(a).addToSet(n.marks.filter((m) => m.type.name !== 'suggestInsert'))));
          });
          if (nodes.length) { const frag = Fragment.fromArray(nodes); tr.insert(start, frag); restored = frag.size; }
        }
        // Caret: Backspace leaves it before the struck-out text; Delete and typing leave it after.
        const oldHead = oldState.selection.head;
        let caret = start + restored + (endB - start);
        if (endB === start && oldHead >= endA) caret = start;
        tr.setSelection(TextSelection.create(tr.doc, Math.min(caret, tr.doc.content.size)));
        return tr;
      },
      props: { handleDrop() { return storage.enabled; } },
    })];
  },
});

/** Highlights comment anchors that exist only as quoted text (comments added by people who can comment but not edit). */
export const commentHighlightKey = new PluginKey<DecorationSet>('commentHighlight');
export const CommentHighlight = Extension.create<{ getAnchors: () => { id: string; text: string }[]; active: () => string | null }>({
  name: 'commentHighlight',
  addOptions() { return { getAnchors: () => [], active: () => null }; },
  addProseMirrorPlugins() {
    const opts = this.options;
    const build = (doc: PMNode) => {
      const decos: Decoration[] = [];
      const marked = new Set<string>();
      doc.descendants((n) => { for (const m of n.marks) if (m.type.name === 'comment') marked.add(m.attrs.commentId); });
      const active = opts.active();
      doc.descendants((n, pos) => {
        for (const m of n.marks) if (m.type.name === 'comment' && m.attrs.commentId === active) decos.push(Decoration.inline(pos, pos + n.nodeSize, { class: 'comment-active' }));
      });
      for (const a of opts.getAnchors()) {
        if (marked.has(a.id) || !a.text || a.text.length < 3) continue;
        let found = false;
        doc.descendants((n, pos) => {
          if (found || !n.isText || !n.text) return !found;
          const i = n.text.indexOf(a.text);
          if (i >= 0) { found = true; decos.push(Decoration.inline(pos + i, pos + i + a.text.length, { class: `comment-mark${a.id === active ? ' comment-active' : ''}`, 'data-comment-id': a.id })); }
          return !found;
        });
      }
      return DecorationSet.create(doc, decos);
    };
    return [new Plugin<DecorationSet>({
      key: commentHighlightKey,
      state: { init: (_, s) => build(s.doc), apply: (tr, old) => (tr.docChanged || tr.getMeta(commentHighlightKey) ? build(tr.doc) : old) },
      props: { decorations(state) { return commentHighlightKey.getState(state); } },
    })];
  },
});
