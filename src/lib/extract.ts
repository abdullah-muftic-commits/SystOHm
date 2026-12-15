/**
 * Full-text extraction for repository files (PDF, Word, text formats). Used to index files for search.
 * Large files are processed by the background worker instead of during upload.
 */
export const EXTRACTABLE = /\.(pdf|docx|txt|md|markdown|csv|tsv|json|html?|xml|bib|ris|tex|r|py|rmd)$/i;

export async function extractText(buf: Buffer, filename: string): Promise<string | null> {
  const name = filename.toLowerCase();
  try {
    if (name.endsWith('.pdf')) {
      const { extractText: pdfText, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(buf));
      const { text } = await pdfText(pdf, { mergePages: true });
      return clean(text as string);
    }
    if (name.endsWith('.docx')) {
      const mammoth = await import('mammoth');
      return clean((await mammoth.extractRawText({ buffer: buf })).value);
    }
    if (/\.html?$/.test(name)) return clean(buf.toString('utf8').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '));
    if (EXTRACTABLE.test(name)) return clean(buf.toString('utf8'));
  } catch (e) {
    console.warn('[extract] failed for', filename, (e as Error).message);
  }
  return null;
}

function clean(s: string) {
  return s.replace(/\u0000/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 500_000);
}
