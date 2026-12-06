/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['IBM Plex Sans', 'system-ui', 'sans-serif'], mono: ['IBM Plex Mono', 'monospace'] },
      colors: {
        ink: { 950: '#17140f', 900: '#1d1913', 800: '#1d1913', 700: '#26211a', 600: '#2e281f', 500: '#3a332a' },
        // Loom theme: warm charcoal ground, linen text; greys tuned for AA contrast on #1d1913 panels
        slate: { 50: '#faf6ef', 100: '#efe8dc', 200: '#ddd3c3', 300: '#c2b7a5', 400: '#a69b89', 500: '#7d7364', 600: '#574f43' },
        known: '#4cc777', want: '#f0a43a', accent: '#8aa9e6', warn: '#f16a5f', cyan2: '#a68bff',
      },
      boxShadow: { glow: '0 0 0 2px #8aa9e6' }  // a ring, not a halo,
    },
  },
  plugins: [],
}
