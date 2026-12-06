/** The loom palette, for places a Tailwind class cannot reach (SVG strokes and fills, inline styles, React Flow).
 *  Keep in step with tailwind.config.js (ink / slate / known / want / accent / warn / cyan2). */
export const LOOM = {
  ground: '#17140f',    // ink-950: page background
  panel: '#1d1913',     // ink-900: panels; also the "gap" drawn under crossing threads
  line: '#3a332a',      // ink-500: panel borders, map grid
  linen: '#efe8dc',     // slate-100: text and plain threads
  linenSoft: '#ddd3c3', // slate-200
  muted: '#c2b7a5',     // slate-300: secondary icons and arrows
  thread: '#8a8070',    // an unmarked topic on the timeline thread
  relates: '#6f665a',   // a plain "relates" edge on the map
  white: '#ffffff',
  known: '#4cc777',
  want: '#f0a43a',
  accent: '#8aa9e6',
  warn: '#f16a5f',
  violet: '#a68bff',    // cyan2: sources / "where it came from"
} as const
