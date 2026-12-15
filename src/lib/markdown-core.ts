/** Client-safe Markdown renderer (raw HTML escaped, URLs restricted). Used by the page editor's live preview. */
import { Marked } from 'marked';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeUrl = (u: string) => (/^(https?:|mailto:|\/(?!\/)|#)/i.test(u.trim()) ? u.trim() : '#');

/**
 * Markdown → HTML for administrator-editable pages. Raw HTML in the source is escaped (never rendered),
 * and links/images are restricted to http(s), mailto and same-site URLs.
 */
const md = new Marked({ gfm: true, breaks: false });
md.use({
  renderer: {
    html({ text }) { return esc(text); },
    link({ href, title, tokens }) {
      const url = safeUrl(href);
      const ext = /^https?:/i.test(url);
      return `<a href="${esc(url)}"${title ? ` title="${esc(title)}"` : ''}${ext ? ' target="_blank" rel="noopener noreferrer nofollow"' : ''}>${this.parser.parseInline(tokens)}</a>`;
    },
    image({ href, title, text }) {
      const url = safeUrl(href);
      return `<img src="${esc(url)}" alt="${esc(text)}"${title ? ` title="${esc(title)}"` : ''} loading="lazy">`;
    },
  },
});

export function renderMarkdown(src: string): string {
  return md.parse(src ?? '', { async: false }) as string;
}
