/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'], mono: ['JetBrains Mono', 'monospace'] },
      colors: {
        ink: { 950: '#0e1116', 900: '#161b22', 800: '#161b22', 700: '#1c2330', 600: '#232b38', 500: '#2d3747' },
        // Midnight theme: text greys tuned for AA contrast on #161b22 panels
        slate: { 50: '#f5f7fa', 100: '#e9edf3', 200: '#d5dbe4', 300: '#aab4c2', 400: '#8f99a9', 500: '#6b7585', 600: '#4a5363' },
        known: '#4cc777', want: '#f0a43a', accent: '#5b9bff', warn: '#f16a5f', cyan2: '#a68bff',
      },
      boxShadow: { glow: '0 0 24px -4px rgba(91,155,255,.55)' },
    },
  },
  plugins: [],
}
