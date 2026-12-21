'use client';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import Placeholder from '@tiptap/extension-placeholder';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import {
  Bold, Italic, Underline, Strikethrough, Code, Heading1, Heading2, Heading3, List, ListOrdered, ListChecks, Quote, Table as TableIcon,
  Image as ImageIcon, Sigma, Link as LinkIcon, Highlighter, Undo2, Redo2, MessageSquarePlus, PenLine, Eye, FileCode, Minus, Quote as CiteIcon,
  Check, X, Wifi, WifiOff, AlignLeft, AlignCenter, AlignRight, Rows3, Columns3, Trash, CircleQuestionMark,
} from 'lucide-react';
import { schemaExtensions } from '@/lib/editor/extensions';
import { SuggestMode, CommentHighlight, commentHighlightKey } from '@/lib/editor/suggest-mode';
import { mentionSuggestion } from '@/lib/editor/mention-suggest';
import { addComment } from '@/app/(app)/resource-actions';
import { CommentsPanel, type CommentRow } from '@/components/resource-client';
import { Avatar, Badge, Textarea, Input, btn } from '@/components/ui';
import { Dialog, Pop, Tip, useToast } from '@/components/ui-client';
import { cn } from '@/lib/utils';
import 'katex/dist/katex.min.css';

export type DocEditorProps = {
  id: string; docName: string; token: string; wsUrl: string;
  user: { id: string; name: string; color: string };
  canEdit: boolean; canComment: boolean; canResolveAll: boolean; locked: boolean;
  comments: CommentRow[]; snapshotHtml: string;
};

type Peer = { clientId: number; name: string; color: string; id: string };
type Mode = 'editing' | 'suggesting' | 'viewing';

export function DocEditor(p: DocEditorProps) {
  const [collab, setCollab] = useState<{ ydoc: Y.Doc; provider: HocuspocusProvider } | null>(null);
  useEffect(() => {
    // Created in an effect (not during render) so React's development double-mount cannot leave a destroyed provider behind.
    const ydoc = new Y.Doc();
    const provider = new HocuspocusProvider({ url: p.wsUrl, name: p.docName, document: ydoc, token: p.token });
    setCollab({ ydoc, provider });
    return () => { provider.destroy(); ydoc.destroy(); };
  }, [p.wsUrl, p.docName, p.token]);
  if (!collab) return <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]"><article className="paper rounded-2xl border border-line bg-surface px-5 py-8 sm:px-12 sm:py-12"><div className="prose-sc" dangerouslySetInnerHTML={{ __html: p.snapshotHtml }} /></article></div>;
  return <DocEditorInner {...p} ydoc={collab.ydoc} provider={collab.provider} />;
}

function DocEditorInner({ ydoc, provider, ...p }: DocEditorProps & { ydoc: Y.Doc; provider: HocuspocusProvider }) {
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [synced, setSynced] = useState(false);
  const [unsynced, setUnsynced] = useState(0);
  const [readonlyScope, setReadonlyScope] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [mode, setMode] = useState<Mode>(p.canEdit ? 'editing' : 'viewing');
  const [panel, setPanel] = useState<'comments' | 'suggestions' | 'outline' | null>('comments');
  const [activeComment, setActiveComment] = useState<string | null>(null);
  const anchorsRef = useRef<{ id: string; text: string }[]>([]);
  const activeRef = useRef<string | null>(null);
  anchorsRef.current = p.comments.filter((c) => c.anchorId && c.anchorText && !c.resolvedAt && !c.parentId).map((c) => ({ id: c.anchorId!, text: c.anchorText! }));
  activeRef.current = activeComment;

  useEffect(() => {
    // Subscribe after mount so provider events never update state during render.
    const onStatus = ({ status }: { status: string }) => setStatus(status as 'connecting' | 'connected' | 'disconnected');
    const onSynced = () => { setSynced(true); setReadonlyScope(provider.authorizedScope === 'readonly'); };
    const onFail = ({ reason }: { reason: string }) => {
      if (reason === 'stale') { router.refresh(); return; } // a version was restored: load the restored text
      setFailed(reason || 'Access was refused by the collaboration server.');
      // Access revoked (membership, role or sharing changed): reload, so the server decides what may still be shown.
      if (/no longer have access|session has ended/i.test(reason ?? '')) router.refresh();
    };
    const onAuth = () => setFailed(null);
    const onUnsynced = ({ number }: { number: number }) => setUnsynced(number);
    provider.on('status', onStatus); provider.on('synced', onSynced); provider.on('authenticationFailed', onFail);
    provider.on('authenticated', onAuth); provider.on('unsyncedChanges', onUnsynced);
    // The server closes a document when permissions, locks or the session change. Re-authenticate on the
    // same socket at once, so the server re-checks access (and refuses it if it was revoked).
    const onClose = () => { setSynced(false); setTimeout(() => { void provider.authenticate(); }, 250); };
    provider.on('close', onClose);
    setStatus(((provider.configuration.websocketProvider as unknown as { status?: string }).status ?? 'connecting') as 'connecting' | 'connected' | 'disconnected');
    if (provider.isSynced) onSynced();
    return () => { provider.off('close', onClose); provider.off('status', onStatus); provider.off('synced', onSynced); provider.off('authenticationFailed', onFail); provider.off('authenticated', onAuth); provider.off('unsyncedChanges', onUnsynced); };
  }, [provider, router]);
  useEffect(() => {
    const aw = provider.awareness;
    if (!aw) return;
    const update = () => {
      const list: Peer[] = [];
      aw.getStates().forEach((s, clientId) => { if (s.user && clientId !== aw.clientID) list.push({ clientId, ...(s.user as Omit<Peer, 'clientId'>) }); });
      setPeers(list);
    };
    aw.on('change', update);
    return () => { aw.off('change', update); };
  }, [provider]);

  const editable = p.canEdit && !p.locked && !readonlyScope && mode !== 'viewing' && !failed;
  const editor = useEditor({
    immediatelyRender: false,
    editable,
    extensions: [
      ...schemaExtensions({ collab: true, mention: { suggestion: mentionSuggestion } }),
      Collaboration.configure({ document: ydoc, field: 'default' }),
      CollaborationCaret.configure({ provider, user: { name: p.user.name, color: p.user.color, id: p.user.id } }),
      Placeholder.configure({ placeholder: ({ node }) => node.type.name === 'heading' ? 'Heading' : 'Write, or type @ to mention someone…' }),
      SuggestMode,
      CommentHighlight.configure({ getAnchors: () => anchorsRef.current, active: () => activeRef.current }),
    ],
    editorProps: {
      attributes: { class: 'prose-sc focus:outline-none min-h-[60vh]', 'aria-label': 'Document text', spellcheck: 'true' },
      handleClickOn: (_view, _pos, _node, _nodePos, event) => {
        const el = (event.target as HTMLElement).closest('[data-comment-id]');
        if (el) { setActiveComment(el.getAttribute('data-comment-id')); setPanel('comments'); }
        return false;
      },
    },
  }, [provider]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editable);
    editor.storage.suggestMode.user = { id: p.user.id, name: p.user.name };
    editor.commands.setSuggestMode(mode === 'suggesting');
  }, [editor, editable, mode, p.user.id, p.user.name]);
  useEffect(() => {
    if (!editor) return;
    editor.view.dispatch(editor.state.tr.setMeta(commentHighlightKey, true));
  }, [editor, activeComment, p.comments]);
  // Commenters cannot edit, but they can still choose "Suggesting" only if they have edit rights.
  useEffect(() => { if (!p.canEdit && mode !== 'viewing') setMode('viewing'); }, [p.canEdit, mode]);
  useEffect(() => {
    // The server closes connections when permissions or locks change; refresh to pick up the new state.
    if (status === 'disconnected' && synced) { const t = setTimeout(() => router.refresh(), 1500); return () => clearTimeout(t); }
  }, [status, synced, router]);

  const offline = failed || (status !== 'connected' && !synced);
  const saveState = !synced ? 'Connecting…' : status !== 'connected' ? 'Offline — changes kept locally' : unsynced > 0 ? 'Saving…' : 'All changes saved';

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0">
        <div className="sticky top-14 z-20 -mx-1 mb-3 rounded-2xl border border-line bg-surface/90 px-2 py-1.5 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-surface/75">
          <div className="flex flex-wrap items-center gap-1">
            {editor && editable && <Toolbar editor={editor} docId={p.id} />}
            {!editable && <span className="px-2 text-xs text-muted">{p.locked ? 'Approved and locked — editing is disabled.' : p.canComment ? 'You can read and comment.' : 'Read only.'}</span>}
            <div className="ml-auto flex items-center gap-2 pl-2">
              <div className="flex -space-x-1.5">
                {peers.slice(0, 5).map((x) => <span key={x.clientId} title={`${x.name} is here`} className="rounded-full ring-2 animate-pop" style={{ ['--tw-ring-color' as string]: x.color }}><Avatar id={x.id} name={x.name} size={24} /></span>)}
              </div>
              <span className={cn('hidden items-center gap-1 text-xs sm:flex', status === 'connected' ? 'text-muted' : 'text-ochre')} aria-live="polite">
                {status === 'connected' ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}{saveState}
              </span>
              {p.canEdit && !p.locked && (
                <div className="flex rounded-lg border border-line p-0.5 text-xs" role="radiogroup" aria-label="Editing mode">
                  {([['editing', PenLine, 'Edit'], ['suggesting', MessageSquarePlus, 'Suggest'], ['viewing', Eye, 'View']] as const).map(([m, I, l]) => (
                    <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)} title={m === 'suggesting' ? 'Your text edits are recorded as suggestions others can accept or reject' : undefined}
                      className={cn('flex items-center gap-1 rounded-md px-2 py-1 transition', mode === m ? (m === 'suggesting' ? 'bg-ochre/15 text-ochre' : 'bg-primary-soft text-primary') : 'text-muted hover:text-ink')}>
                      <I className="h-3.5 w-3.5" /><span className="hidden md:inline">{l}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        {mode === 'suggesting' && <div className="mb-3 flex items-center gap-2 rounded-xl border border-ochre/30 bg-ochre/10 px-3 py-2 text-xs text-ink-2 animate-fade-in"><MessageSquarePlus className="h-4 w-4 text-ochre" />Suggesting: text you type or delete is shown as a suggestion. New paragraphs and formatting changes are applied directly and are not tracked.</div>}
        <article className="paper relative rounded-2xl border border-line bg-surface px-5 py-8 shadow-[0_1px_0_rgb(0_0_0/0.02),0_12px_40px_-24px_rgb(60_40_20/0.25)] sm:px-12 sm:py-12">
          {failed && <div className="mb-4 rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">Live editing is unavailable: {failed}. Showing the last saved text.</div>}
          {offline && !failed && !synced && <div className="mb-4 flex items-center gap-2 text-xs text-muted"><span className="h-2 w-2 animate-pulse rounded-full bg-ochre" />Connecting to the collaboration server… the last saved text is shown meanwhile.</div>}
          {(!synced || failed) && !/no longer have access|session has ended/i.test(failed ?? '') && <div className="prose-sc" dangerouslySetInnerHTML={{ __html: p.snapshotHtml }} />}
          <div className={cn(!synced || failed ? 'hidden' : 'animate-fade-in')}>
            {editor && <SelectionMenu editor={editor} canComment={p.canComment} canEdit={editable} docId={p.id} onCommented={(aid) => { setActiveComment(aid); setPanel('comments'); router.refresh(); }} />}
            <EditorContent editor={editor} />
          </div>
        </article>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><CircleQuestionMark className="h-3.5 w-3.5" />Type <b>@</b> to mention, <b>$x^2$</b> for inline maths. Changes save automatically; versions are kept every {10} minutes and can be named.</p>
      </div>

      <aside className="xl:sticky xl:top-16 xl:max-h-[calc(100vh-5rem)] xl:overflow-y-auto">
        <div className="mb-3 flex rounded-xl border border-line bg-surface p-1 text-sm">
          {(['comments', 'suggestions', 'outline'] as const).map((k) => (
            <button key={k} onClick={() => setPanel(panel === k ? null : k)} className={cn('flex-1 rounded-lg px-2 py-1.5 capitalize transition', panel === k ? 'bg-primary-soft font-medium text-primary' : 'text-muted hover:text-ink')}>{k}</button>
          ))}
        </div>
        {panel === 'comments' && (
          <div className="animate-fade-in">
            {activeComment && <button onClick={() => setActiveComment(null)} className="mb-2 text-xs text-primary hover:underline">← Show all comments</button>}
            <CommentsPanel resourceId={p.id} comments={p.comments} canComment={p.canComment} userId={p.user.id} canResolveAll={p.canResolveAll}
              anchorFilter={activeComment} onAnchorClick={(a) => { setActiveComment(a); scrollToAnchor(editor, a); }}
              emptyText="No comments yet. Select text in the document to comment on a passage." />
          </div>
        )}
        {panel === 'suggestions' && editor && <SuggestionsPanel editor={editor} canResolve={p.canEdit && !p.locked} />}
        {panel === 'outline' && editor && <Outline editor={editor} />}
      </aside>
    </div>
  );
}

function scrollToAnchor(editor: Editor | null, anchorId: string) {
  const el = editor?.view.dom.querySelector(`[data-comment-id="${CSS.escape(anchorId)}"]`);
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/* -------------------------------------------------------------------------- Toolbar */
function TB({ on, active, label, children, disabled }: { on: () => void; active?: boolean; label: string; children: React.ReactNode; disabled?: boolean }) {
  return (
    <Tip content={label}>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={on} aria-label={label} aria-pressed={active} disabled={disabled}
        className={cn('flex h-8 w-8 items-center justify-center rounded-lg transition disabled:opacity-40', active ? 'bg-primary-soft text-primary' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}>
        {children}
      </button>
    </Tip>
  );
}
const Sep = () => <span className="mx-0.5 h-5 w-px bg-line" aria-hidden />;

function Toolbar({ editor, docId }: { editor: Editor; docId: string }) {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((x) => x + 1); editor.on('transaction', f); return () => { editor.off('transaction', f); }; }, [editor]);
  const c = () => editor.chain().focus();
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const uploadImage = async (f: File) => {
    const fd = new FormData(); fd.append('file', f);
    const r = await fetch(`/api/docs/${docId}/images`, { method: 'POST', body: fd });
    const j = await r.json();
    if (!r.ok) { toast('error', j.error ?? 'Upload failed'); return; }
    c().setImage({ src: j.url, alt: f.name }).run();
  };
  const inTable = editor.isActive('table');
  return (
    <div className="flex flex-wrap items-center gap-0.5" role="toolbar" aria-label="Formatting">
      <TB label="Undo (Ctrl+Z)" on={() => c().undo().run()} disabled={!editor.can().undo()}><Undo2 className="h-4 w-4" /></TB>
      <TB label="Redo (Ctrl+Shift+Z)" on={() => c().redo().run()} disabled={!editor.can().redo()}><Redo2 className="h-4 w-4" /></TB>
      <Sep />
      <TB label="Heading 1" active={editor.isActive('heading', { level: 1 })} on={() => c().toggleHeading({ level: 1 }).run()}><Heading1 className="h-4 w-4" /></TB>
      <TB label="Heading 2" active={editor.isActive('heading', { level: 2 })} on={() => c().toggleHeading({ level: 2 }).run()}><Heading2 className="h-4 w-4" /></TB>
      <TB label="Heading 3" active={editor.isActive('heading', { level: 3 })} on={() => c().toggleHeading({ level: 3 }).run()}><Heading3 className="h-4 w-4" /></TB>
      <Sep />
      <TB label="Bold (Ctrl+B)" active={editor.isActive('bold')} on={() => c().toggleBold().run()}><Bold className="h-4 w-4" /></TB>
      <TB label="Italic (Ctrl+I)" active={editor.isActive('italic')} on={() => c().toggleItalic().run()}><Italic className="h-4 w-4" /></TB>
      <TB label="Underline (Ctrl+U)" active={editor.isActive('underline')} on={() => c().toggleUnderline().run()}><Underline className="h-4 w-4" /></TB>
      <TB label="Strikethrough" active={editor.isActive('strike')} on={() => c().toggleStrike().run()}><Strikethrough className="h-4 w-4" /></TB>
      <TB label="Highlight" active={editor.isActive('highlight')} on={() => c().toggleHighlight().run()}><Highlighter className="h-4 w-4" /></TB>
      <TB label="Inline code" active={editor.isActive('code')} on={() => c().toggleCode().run()}><Code className="h-4 w-4" /></TB>
      <LinkButton editor={editor} />
      <Sep />
      <TB label="Bulleted list" active={editor.isActive('bulletList')} on={() => c().toggleBulletList().run()}><List className="h-4 w-4" /></TB>
      <TB label="Numbered list" active={editor.isActive('orderedList')} on={() => c().toggleOrderedList().run()}><ListOrdered className="h-4 w-4" /></TB>
      <TB label="Checklist" active={editor.isActive('taskList')} on={() => c().toggleTaskList().run()}><ListChecks className="h-4 w-4" /></TB>
      <TB label="Quote" active={editor.isActive('blockquote')} on={() => c().toggleBlockquote().run()}><Quote className="h-4 w-4" /></TB>
      <TB label="Code block" active={editor.isActive('codeBlock')} on={() => c().toggleCodeBlock().run()}><FileCode className="h-4 w-4" /></TB>
      <Sep />
      <TB label="Align left" active={editor.isActive({ textAlign: 'left' })} on={() => c().setTextAlign('left').run()}><AlignLeft className="h-4 w-4" /></TB>
      <TB label="Align centre" active={editor.isActive({ textAlign: 'center' })} on={() => c().setTextAlign('center').run()}><AlignCenter className="h-4 w-4" /></TB>
      <TB label="Align right" active={editor.isActive({ textAlign: 'right' })} on={() => c().setTextAlign('right').run()}><AlignRight className="h-4 w-4" /></TB>
      <Sep />
      <TB label="Insert table" on={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><TableIcon className="h-4 w-4" /></TB>
      {inTable && <>
        <TB label="Add row below" on={() => c().addRowAfter().run()}><Rows3 className="h-4 w-4" /></TB>
        <TB label="Add column right" on={() => c().addColumnAfter().run()}><Columns3 className="h-4 w-4" /></TB>
        <TB label="Delete row" on={() => c().deleteRow().run()}><Minus className="h-4 w-4" /></TB>
        <TB label="Delete table" on={() => c().deleteTable().run()}><Trash className="h-4 w-4" /></TB>
      </>}
      <TB label="Insert image" on={() => fileRef.current?.click()}><ImageIcon className="h-4 w-4" /></TB>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadImage(f); e.target.value = ''; }} />
      <MathButton editor={editor} />
      <CitationButton editor={editor} />
      <TB label="Divider" on={() => c().setHorizontalRule().run()}><Minus className="h-4 w-4" /></TB>
    </div>
  );
}

function LinkButton({ editor }: { editor: Editor }) {
  const [url, setUrl] = useState('');
  return (
    <Pop trigger={<button type="button" aria-label="Link" className={cn('flex h-8 w-8 items-center justify-center rounded-lg', editor.isActive('link') ? 'bg-primary-soft text-primary' : 'text-ink-2 hover:bg-surface-2')} onClick={() => setUrl(editor.getAttributes('link').href ?? '')}><LinkIcon className="h-4 w-4" /></button>}>
      <form className="flex w-80 gap-2" onSubmit={(e) => { e.preventDefault(); const u = url.trim(); if (!u) editor.chain().focus().unsetLink().run(); else editor.chain().focus().extendMarkRange('link').setLink({ href: /^(https?:|mailto:|\/)/.test(u) ? u : `https://${u}` }).run(); }}>
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… (empty removes link)" autoFocus className="h-8" />
        <button className={btn('primary', 'sm')}>Apply</button>
      </form>
    </Pop>
  );
}

function MathButton({ editor }: { editor: Editor }) {
  const [latex, setLatex] = useState('');
  const [block, setBlock] = useState(false);
  return (
    <Pop trigger={<button type="button" aria-label="Insert maths" className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2"><Sigma className="h-4 w-4" /></button>}>
      <form className="w-80 space-y-2" onSubmit={(e) => { e.preventDefault(); if (!latex.trim()) return; if (block) editor.chain().focus().insertBlockMath({ latex }).run(); else editor.chain().focus().insertInlineMath({ latex }).run(); setLatex(''); }}>
        <Input value={latex} onChange={(e) => setLatex(e.target.value)} placeholder="LaTeX, e.g. R_0 = \beta / \gamma" autoFocus className="font-mono text-xs" />
        <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} />Display as a separate block</label>
        <button className={btn('primary', 'sm')}>Insert</button>
      </form>
    </Pop>
  );
}

function CitationButton({ editor }: { editor: Editor }) {
  const [label, setLabel] = useState(''); const [ref, setRef] = useState('');
  return (
    <Pop trigger={<button type="button" aria-label="Insert citation" className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2"><CiteIcon className="h-4 w-4 rotate-180" /></button>}>
      <form className="w-80 space-y-2" onSubmit={(e) => { e.preventDefault(); if (!label.trim()) return; editor.chain().focus().insertContent({ type: 'citation', attrs: { label: label.trim(), ref: ref.trim().replace(/^https?:\/\/doi\.org\//, '') || null } }).insertContent(' ').run(); setLabel(''); setRef(''); }}>
        <p className="text-xs font-medium text-ink">Insert citation</p>
        <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label, e.g. Zinsstag et al. 2011" autoFocus />
        <Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="DOI (10.…) or URL — optional" />
        <button className={btn('primary', 'sm')}>Insert</button>
      </form>
    </Pop>
  );
}

/* -------------------------------------------------------------------------- Selection bubble: format + comment */
function SelectionMenu({ editor, canComment, canEdit, docId, onCommented }: { editor: Editor; canComment: boolean; canEdit: boolean; docId: string; onCommented: (anchorId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [quote, setQuote] = useState('');
  const range = useRef<{ from: number; to: number } | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const begin = () => {
    const { from, to } = editor.state.selection;
    range.current = { from, to };
    setQuote(editor.state.doc.textBetween(from, to, ' ').slice(0, 300));
    setOpen(true);
  };
  const submit = () => start(async () => {
    const anchorId = crypto.randomUUID();
    const fd = new FormData(); fd.set('body', body); fd.set('anchor_id', anchorId); fd.set('anchor_text', quote);
    const r = await addComment(docId, fd);
    if (!r.ok) { toast('error', r.error); return; }
    if (canEdit && range.current) editor.chain().setTextSelection(range.current).setMark('comment', { commentId: anchorId }).run();
    setOpen(false); setBody(''); onCommented(anchorId);
  });
  return (
    <>
      <BubbleMenu editor={editor} shouldShow={({ state }) => !state.selection.empty && (canComment || canEdit)} options={{ placement: 'top' }}>
        <div className="flex items-center gap-0.5 rounded-xl border border-line bg-surface p-1 shadow-lg animate-pop">
          {canEdit && <>
            <TB label="Bold" active={editor.isActive('bold')} on={() => editor.chain().focus().toggleBold().run()}><Bold className="h-4 w-4" /></TB>
            <TB label="Italic" active={editor.isActive('italic')} on={() => editor.chain().focus().toggleItalic().run()}><Italic className="h-4 w-4" /></TB>
            <TB label="Highlight" active={editor.isActive('highlight')} on={() => editor.chain().focus().toggleHighlight().run()}><Highlighter className="h-4 w-4" /></TB>
            <Sep />
          </>}
          {canComment && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={begin} className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-ink-2 hover:bg-surface-2"><MessageSquarePlus className="h-4 w-4 text-ochre" />Comment</button>}
        </div>
      </BubbleMenu>
      <Dialog open={open} onOpenChange={setOpen} title="Comment on this passage">
        <blockquote className="mb-3 border-l-2 border-ochre pl-3 text-sm italic text-muted">“{quote}”</blockquote>
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Your comment… Use @[Name](id) mentions from the people picker or type a name." autoFocus className="min-h-24" />
        <div className="mt-3 flex justify-end gap-2">
          <button className={btn('ghost')} onClick={() => setOpen(false)}>Cancel</button>
          <button className={btn('primary')} disabled={!body.trim() || pending} onClick={submit}>{pending ? 'Posting…' : 'Comment'}</button>
        </div>
      </Dialog>
    </>
  );
}

/* -------------------------------------------------------------------------- Suggestions review */
function SuggestionsPanel({ editor, canResolve }: { editor: Editor; canResolve: boolean }) {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((x) => x + 1); editor.on('update', f); return () => { editor.off('update', f); }; }, [editor]);
  const items = useMemo(() => {
    // One entry per suggestion; a deletion and insertion made together read as a replacement.
    const map = new Map<string, { sid: string; ins: string; del: string; author: string; at: string | null; pos: number }>();
    editor.state.doc.descendants((n, pos) => {
      for (const m of n.marks) if (m.type.name === 'suggestInsert' || m.type.name === 'suggestDelete') {
        const e = map.get(m.attrs.sid) ?? { sid: m.attrs.sid, ins: '', del: '', author: m.attrs.authorName ?? 'Someone', at: m.attrs.at, pos };
        if (m.type.name === 'suggestInsert') e.ins += n.text ?? ''; else e.del += n.text ?? '';
        map.set(m.attrs.sid, e);
      }
    });
    return [...map.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, editor.state.doc]);
  if (!items.length) return <p className="rounded-xl border border-dashed border-line p-4 text-sm text-muted animate-fade-in">No open suggestions. Switch to <b>Suggest</b> mode to propose changes others can accept or reject.</p>;
  return (
    <div className="space-y-2 animate-fade-in">
      {canResolve && <div className="flex gap-2">
        <button className={btn('secondary', 'xs')} onClick={() => editor.commands.acceptAllSuggestions()}><Check className="h-3.5 w-3.5" />Accept all</button>
        <button className={btn('ghost', 'xs')} onClick={() => editor.commands.rejectAllSuggestions()}><X className="h-3.5 w-3.5" />Reject all</button>
      </div>}
      {items.map((s) => (
        <div key={s.sid} className="rounded-xl border border-line bg-surface p-3">
          <div className="flex items-center gap-2 text-xs"><Badge tone={s.ins && s.del ? 'ochre' : s.ins ? 'success' : 'danger'}>{s.ins && s.del ? 'Replace' : s.ins ? 'Insert' : 'Delete'}</Badge><span className="text-muted">{s.author}{s.at ? ` · ${new Date(s.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</span></div>
          <button className="mt-1.5 block w-full text-left text-sm" onClick={() => editor.chain().focus().setTextSelection(s.pos).scrollIntoView().run()}>
            {s.del && <del className="text-danger">{s.del.slice(0, 140)}</del>}{s.del && s.ins && <span className="text-muted"> → </span>}{s.ins && <span className="text-success">{s.ins.slice(0, 140)}</span>}
          </button>
          {canResolve && <div className="mt-2 flex gap-2">
            <button className={btn('secondary', 'xs')} onClick={() => editor.commands.acceptSuggestion(s.sid)}><Check className="h-3.5 w-3.5" />Accept</button>
            <button className={btn('ghost', 'xs')} onClick={() => editor.commands.rejectSuggestion(s.sid)}><X className="h-3.5 w-3.5" />Reject</button>
          </div>}
        </div>
      ))}
    </div>
  );
}

function Outline({ editor }: { editor: Editor }) {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((x) => x + 1); editor.on('update', f); return () => { editor.off('update', f); }; }, [editor]);
  const heads: { level: number; text: string; pos: number }[] = [];
  editor.state.doc.descendants((n, pos) => { if (n.type.name === 'heading') heads.push({ level: n.attrs.level, text: n.textContent, pos }); return n.type.name !== 'heading'; });
  const words = editor.storage.characterCount ? 0 : (editor.getText().match(/\S+/g) ?? []).length;
  return (
    <nav className="rounded-xl border border-line bg-surface p-3 animate-fade-in" aria-label="Document outline">
      {heads.length === 0 && <p className="text-sm text-muted">Add headings to build an outline.</p>}
      <ul className="space-y-0.5">
        {heads.map((h, i) => (
          <li key={i}><button onClick={() => { editor.chain().focus().setTextSelection(h.pos + 1).scrollIntoView().run(); }} className="block w-full truncate rounded-md px-2 py-1 text-left text-sm text-ink-2 hover:bg-surface-2" style={{ paddingLeft: `${(h.level - 1) * 12 + 8}px` }}>{h.text || 'Untitled heading'}</button></li>
        ))}
      </ul>
      <p className="mt-3 border-t border-line pt-2 text-xs text-muted">{words.toLocaleString()} words</p>
    </nav>
  );
}

