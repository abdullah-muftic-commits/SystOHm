import { Mark, Node, mergeAttributes } from '@tiptap/core';

/** Inline comment anchor. The comment itself lives in the `comments` table (anchor_id = commentId). */
export const CommentMark = Mark.create({
  name: 'comment',
  inclusive: false,
  excludes: '',
  addAttributes() {
    return { commentId: { default: null, parseHTML: (el) => el.getAttribute('data-comment-id'), renderHTML: (a) => ({ 'data-comment-id': a.commentId }) } };
  },
  parseHTML() { return [{ tag: 'span[data-comment-id]' }]; },
  renderHTML({ HTMLAttributes }) { return ['span', mergeAttributes(HTMLAttributes, { class: 'comment-mark' }), 0]; },
});

const suggestionAttrs = {
  sid: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('data-sid'), renderHTML: (a: Record<string, unknown>) => ({ 'data-sid': a.sid }) },
  author: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('data-author'), renderHTML: (a: Record<string, unknown>) => ({ 'data-author': a.author }) },
  authorName: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('data-author-name'), renderHTML: (a: Record<string, unknown>) => ({ 'data-author-name': a.authorName, title: `Suggested by ${a.authorName ?? 'someone'}` }) },
  at: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('data-at'), renderHTML: (a: Record<string, unknown>) => ({ 'data-at': a.at }) },
};

/** Suggested insertion (tracked change). Accepting removes the mark; rejecting deletes the text. */
export const SuggestInsert = Mark.create({
  name: 'suggestInsert',
  inclusive: false,
  excludes: 'suggestDelete',
  addAttributes() { return suggestionAttrs; },
  parseHTML() { return [{ tag: 'ins[data-sid]' }]; },
  renderHTML({ HTMLAttributes }) { return ['ins', mergeAttributes(HTMLAttributes, { class: 'suggest-ins' }), 0]; },
});

/** Suggested deletion (tracked change). Accepting deletes the text; rejecting removes the mark. */
export const SuggestDelete = Mark.create({
  name: 'suggestDelete',
  inclusive: false,
  excludes: 'suggestInsert',
  addAttributes() { return suggestionAttrs; },
  parseHTML() { return [{ tag: 'del[data-sid]' }]; },
  renderHTML({ HTMLAttributes }) { return ['del', mergeAttributes(HTMLAttributes, { class: 'suggest-del' }), 0]; },
});

/** Inline citation: a short label (e.g. "Zinsstag 2011") with an optional DOI / URL / repository reference. */
export const Citation = Node.create({
  name: 'citation',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      label: { default: '', parseHTML: (el) => el.getAttribute('data-label') ?? el.textContent },
      ref: { default: null, parseHTML: (el) => el.getAttribute('data-ref') },
      resourceId: { default: null, parseHTML: (el) => el.getAttribute('data-resource-id') },
    };
  },
  parseHTML() { return [{ tag: 'cite[data-citation]' }]; },
  renderHTML({ node }) {
    const ref = node.attrs.ref as string | null;
    const href = node.attrs.resourceId ? `/r/${node.attrs.resourceId}` : ref ? (ref.startsWith('10.') ? `https://doi.org/${ref}` : ref) : null;
    return ['cite', { 'data-citation': '', 'data-label': node.attrs.label, 'data-ref': ref, 'data-resource-id': node.attrs.resourceId, class: 'citation', title: href ?? undefined },
      href ? ['a', { href, target: '_blank', rel: 'noopener noreferrer' }, `(${node.attrs.label})`] : `(${node.attrs.label})`];
  },
  renderText({ node }) { return `(${node.attrs.label})`; },
});
