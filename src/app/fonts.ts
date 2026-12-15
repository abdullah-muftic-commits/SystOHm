import { IBM_Plex_Mono, IBM_Plex_Sans, Inter, JetBrains_Mono, Newsreader, Plus_Jakarta_Sans, Source_Code_Pro, Source_Sans_3, Source_Serif_4 } from 'next/font/google';

// next/font requires literal options in each call. Only the default pairing (IBM Plex) is preloaded; the others download only when an administrator selects them.
const plexSans = IBM_Plex_Sans({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-plex-sans', weight: ['400', '500', '600', '700'], style: ['normal', 'italic'] });
const plexMono = IBM_Plex_Mono({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-plex-mono', weight: ['400', '500', '600'] });
const sourceSerif = Source_Serif_4({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-source-serif', preload: false, axes: ['opsz'] });
const sourceSans = Source_Sans_3({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-source-sans', preload: false });
const sourceCode = Source_Code_Pro({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-source-code', preload: false });
const inter = Inter({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-inter', preload: false, axes: ['opsz'] });
const jetbrains = JetBrains_Mono({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-jetbrains', preload: false });
const newsreader = Newsreader({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-newsreader', preload: false, axes: ['opsz'], style: ['normal', 'italic'] });
const jakarta = Plus_Jakarta_Sans({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-jakarta', preload: false });

export const fontVariables = [plexSans, plexMono, sourceSerif, sourceSans, sourceCode, inter, jetbrains, newsreader, jakarta].map((f) => f.variable).join(' ');
