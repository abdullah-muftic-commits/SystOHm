import { generateHTML, generateJSON } from '@tiptap/html/server';
import { marked } from 'marked';
import { schemaExtensions } from './extensions';

/* Import / export conversions. Every path goes through the shared schema; anything the schema
 * cannot represent (e.g. Word comments, page layout, footnotes) is dropped and reported to the user. */

type J = { type?: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: J[] };
const ext = () => schemaExtensions();

export function jsonToHtml(doc: unknown): string {
  return generateHTML((doc ?? { type: 'doc', content: [] }) as never, ext());
}

/** HTML → document JSON. Scripts, styles and unknown elements are discarded by the schema parser. */
export function htmlToJson(html: string): J {
  const clean = html.replace(/<(script|style|iframe|object|embed)[\s\S]*?<\/\1>/gi, '').replace(/\son\w+="[^"]*"/gi, '');
  return generateJSON(clean, ext()) as J;
}

export async function markdownToJson(md: string): Promise<J> {
  // $…$ and $$…$$ become math nodes; everything else is standard CommonMark/GFM.
  const withMath = md
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, l) => `<div data-type="block-math" data-latex="${escapeAttr(l.trim())}"></div>`)
    .replace(/(^|[^\\$])\$([^$\n]+?)\$/g, (_, p, l) => `${p}<span data-type="inline-math" data-latex="${escapeAttr(l)}"></span>`);
  const html = await marked.parse(withMath, { gfm: true });
  const tasks = html.replace(/<li>\s*<input([^>]*)>\s*/gi, (_m, a: string) => /type="checkbox"/.test(a) ? `<li data-type="taskItem" data-checked="${/checked/.test(a)}">` : _m)
    .replace(/<ul>(\s*<li data-type="taskItem")/g, '<ul data-type="taskList">$1');
  return htmlToJson(tasks);
}

function escapeAttr(s: string) { return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }

/** Document JSON → Markdown (GFM). Tracked insertions are kept, tracked deletions are kept too and marked with ~~ so nothing is silently lost. */
export function jsonToMarkdown(doc: unknown): string {
  const inline = (nodes: J[] = []): string => nodes.map((n) => {
    if (n.type === 'hardBreak') return '  \n';
    if (n.type === 'mention') return `@${n.attrs?.label ?? ''}`;
    if (n.type === 'citation') return n.attrs?.ref ? `([${n.attrs.label}](${String(n.attrs.ref).startsWith('10.') ? `https://doi.org/${n.attrs.ref}` : n.attrs.ref}))` : `(${n.attrs?.label})`;
    if (n.type === 'inlineMath') return `$${n.attrs?.latex ?? ''}$`;
    if (n.type === 'image') return `![${n.attrs?.alt ?? ''}](${n.attrs?.src ?? ''})`;
    let t = (n.text ?? '').replace(/([*_`\\[\]])/g, '\\$1');
    for (const m of n.marks ?? []) {
      if (m.type === 'bold') t = `**${t}**`;
      else if (m.type === 'italic') t = `*${t}*`;
      else if (m.type === 'strike' || m.type === 'suggestDelete') t = `~~${t}~~`;
      else if (m.type === 'code') t = `\`${n.text}\``;
      else if (m.type === 'link') t = `[${t}](${m.attrs?.href})`;
      else if (m.type === 'highlight') t = `==${t}==`;
    }
    return t;
  }).join('');
  const block = (n: J, indent = ''): string => {
    switch (n.type) {
      case 'heading': return `${'#'.repeat(Number(n.attrs?.level ?? 1))} ${inline(n.content)}`;
      case 'paragraph': return indent + inline(n.content);
      case 'blockquote': return (n.content ?? []).map((c) => block(c)).join('\n\n').split('\n').map((l) => `> ${l}`).join('\n');
      case 'codeBlock': return '```' + (n.attrs?.language ?? '') + '\n' + (n.content ?? []).map((c) => c.text).join('') + '\n```';
      case 'horizontalRule': return '---';
      case 'blockMath': return `$$\n${n.attrs?.latex ?? ''}\n$$`;
      case 'image': return `![${n.attrs?.alt ?? ''}](${n.attrs?.src ?? ''})`;
      case 'bulletList': case 'orderedList': case 'taskList':
        return (n.content ?? []).map((li, i) => {
          const marker = n.type === 'orderedList' ? `${i + 1}.` : n.type === 'taskList' ? `- [${li.attrs?.checked ? 'x' : ' '}]` : '-';
          const [first, ...rest] = li.content ?? [];
          return `${indent}${marker} ${first ? block(first).trim() : ''}` + rest.map((c) => '\n' + block(c, indent + '   ')).join('');
        }).join('\n');
      case 'table': {
        const rows = (n.content ?? []).map((r) => (r.content ?? []).map((c) => (c.content ?? []).map((p) => inline(p.content)).join(' ').replace(/\|/g, '\\|')));
        if (!rows.length) return '';
        const head = rows[0], cols = head.length;
        return [`| ${head.join(' | ')} |`, `|${' --- |'.repeat(cols)}`, ...rows.slice(1).map((r) => `| ${r.join(' | ')} |`)].join('\n');
      }
      default: return (n.content ?? []).map((c) => block(c, indent)).join('\n\n');
    }
  };
  return ((doc as J)?.content ?? []).map((n) => block(n)).join('\n\n').replace(/\n{3,}/g, '\n\n') + '\n';
}

/** DOCX → document JSON via mammoth (text, headings, lists, tables, links, bold/italic). Reports what was not converted. */
export async function docxToJson(buf: Buffer): Promise<{ doc: J; warnings: string[] }> {
  const mammoth = await import('mammoth');
  const res = await mammoth.convertToHtml({ buffer: buf }, { convertImage: mammoth.images.imgElement(async () => ({ src: '' })) });
  const warnings = [...new Set(res.messages.filter((m) => m.type === 'warning').map((m) => m.message))].slice(0, 10);
  warnings.unshift('Images, comments, tracked changes, footnotes and page layout in the Word file are not imported.');
  return { doc: htmlToJson(res.value.replace(/<img src=""[^>]*>/g, '')), warnings };
}

/** Document JSON → DOCX (headings, paragraphs, lists, tables, links, inline formatting, math as LaTeX text). */
export async function jsonToDocx(doc: unknown, meta: { title: string; author?: string }): Promise<Buffer> {
  const d = await import('docx');
  type Run = InstanceType<typeof d.TextRun> | InstanceType<typeof d.ExternalHyperlink>;
  const runs = (nodes: J[] = [], extra: Record<string, unknown> = {}): Run[] => nodes.flatMap<Run>((n) => {
    if (n.type === 'hardBreak') return [new d.TextRun({ text: '', break: 1 })];
    if (n.type === 'mention') return [new d.TextRun({ text: `@${n.attrs?.label ?? ''}`, color: '163020', ...extra })];
    if (n.type === 'citation') return [new d.TextRun({ text: `(${n.attrs?.label ?? ''})`, ...extra })];
    if (n.type === 'inlineMath') return [new d.TextRun({ text: String(n.attrs?.latex ?? ''), font: 'Cambria Math', ...extra })];
    if (n.type !== 'text') return [];
    const ms = new Set((n.marks ?? []).map((m) => m.type));
    const opts = { text: n.text ?? '', bold: ms.has('bold'), italics: ms.has('italic'), strike: ms.has('strike') || ms.has('suggestDelete'),
      underline: ms.has('underline') || ms.has('suggestInsert') ? {} : undefined, font: ms.has('code') ? 'Consolas' : undefined,
      highlight: ms.has('highlight') ? 'yellow' as const : undefined, ...extra };
    const link = n.marks?.find((m) => m.type === 'link');
    if (link) return [new d.ExternalHyperlink({ link: String(link.attrs?.href), children: [new d.TextRun({ ...opts, style: 'Hyperlink' })] })];
    return [new d.TextRun(opts)];
  });
  const H = [d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3, d.HeadingLevel.HEADING_4];
  const blocks = (nodes: J[] = [], level = 0): (InstanceType<typeof d.Paragraph> | InstanceType<typeof d.Table>)[] => nodes.flatMap((n) => {
    switch (n.type) {
      case 'heading': return [new d.Paragraph({ heading: H[Number(n.attrs?.level ?? 1) - 1], children: runs(n.content) })];
      case 'paragraph': return [new d.Paragraph({ children: runs(n.content), alignment: n.attrs?.textAlign === 'center' ? d.AlignmentType.CENTER : n.attrs?.textAlign === 'right' ? d.AlignmentType.RIGHT : undefined })];
      case 'blockquote': return blocks(n.content, level).map((p) => p instanceof d.Paragraph ? p : p);
      case 'codeBlock': return [new d.Paragraph({ children: [new d.TextRun({ text: (n.content ?? []).map((c) => c.text).join(''), font: 'Consolas' })] })];
      case 'blockMath': return [new d.Paragraph({ alignment: d.AlignmentType.CENTER, children: [new d.TextRun({ text: String(n.attrs?.latex ?? ''), font: 'Cambria Math' })] })];
      case 'horizontalRule': return [new d.Paragraph({ thematicBreak: true, children: [] })];
      case 'bulletList': case 'orderedList': case 'taskList':
        return (n.content ?? []).flatMap((li) => (li.content ?? []).flatMap((c, i) => {
          if (c.type === 'paragraph' && i === 0) {
            const prefix = n.type === 'taskList' ? [new d.TextRun({ text: li.attrs?.checked ? '☑ ' : '☐ ' })] : [];
            return [new d.Paragraph({ children: [...prefix, ...runs(c.content)], ...(n.type === 'orderedList' ? { numbering: { reference: 'ol', level: Math.min(level, 2) } } : n.type === 'bulletList' ? { bullet: { level: Math.min(level, 2) } } : {}) })];
          }
          return blocks([c], level + 1);
        }));
      case 'table': return [new d.Table({ width: { size: 100, type: d.WidthType.PERCENTAGE }, rows: (n.content ?? []).map((r) => new d.TableRow({
        children: (r.content ?? []).map((c) => new d.TableCell({ children: blocks(c.content).filter((x): x is InstanceType<typeof d.Paragraph> => x instanceof d.Paragraph) })) })) })];
      default: return [];
    }
  });
  const file = new d.Document({
    creator: meta.author ?? 'SystOHm Connect', title: meta.title,
    numbering: { config: [{ reference: 'ol', levels: [0, 1, 2].map((l) => ({ level: l, format: d.LevelFormat.DECIMAL, text: `%${l + 1}.`, alignment: d.AlignmentType.START })) }] },
    sections: [{ children: [new d.Paragraph({ heading: d.HeadingLevel.TITLE, children: [new d.TextRun(meta.title)] }), ...blocks((doc as J)?.content)] }],
  });
  return Buffer.from(await d.Packer.toBuffer(file));
}
