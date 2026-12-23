/** Typeface pairings an administrator can choose in Admin → Appearance. Each sets body, heading and data (mono) faces. */
export const TYPEFACES = {
  schibsted: { label: 'Schibsted Grotesk', note: 'Schibsted Grotesk throughout with JetBrains Mono for codes. Confident headings, easy to read (default).', sample: 'var(--font-schibsted)' },
  humanist: { label: 'Newsreader & Source Sans', note: 'Warm editorial headings, open humanist text and Plex Mono for data.', sample: 'var(--font-newsreader)' },
  plex: { label: 'IBM Plex', note: 'Plex Sans for text and headings, Plex Mono for codes and dates. Neutral and institutional.', sample: 'var(--font-plex-sans)' },
  source: { label: 'Source', note: 'Source Serif headings with Source Sans text and Source Code Pro. Scholarly, journal-like.', sample: 'var(--font-source-serif)' },
  inter: { label: 'Inter', note: 'Inter throughout with bold headings and JetBrains Mono.', sample: 'var(--font-inter)' },
  classic: { label: 'Newsreader & Jakarta', note: 'Newsreader serif headings with Plus Jakarta Sans text (the earlier look).', sample: 'var(--font-newsreader)' },
} as const;
export type TypefaceKey = keyof typeof TYPEFACES;
export const TYPEFACE_KEYS = Object.keys(TYPEFACES) as TypefaceKey[];
export const DEFAULT_TYPEFACE: TypefaceKey = 'schibsted';
export const isTypeface = (v: unknown): v is TypefaceKey => typeof v === 'string' && v in TYPEFACES;
