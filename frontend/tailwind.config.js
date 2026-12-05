/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'], mono: ['JetBrains Mono', 'monospace'] },
      colors: {
        ink: { 950: '#07080d', 900: '#0b0d15', 800: '#11141f', 700: '#181c2b', 600: '#232842', 500: '#2f3556' },
        known: '#34d399', want: '#fbbf24', accent: '#8b7cff', warn: '#fb7185', cyan2: '#22d3ee',
      },
      boxShadow: { glow: '0 0 24px -4px rgba(139,124,255,.55)' },
    },
  },
  plugins: [],
}
