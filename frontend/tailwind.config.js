/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'], mono: ['JetBrains Mono', 'monospace'] },
      colors: {
        ink: { 950: '#101318', 900: '#ffffff', 800: '#ffffff', 700: '#f6f7f9', 600: '#ffffff', 500: '#eef0f4' },
        // Mist theme: slate is inverted so existing text classes read dark on frosted light panels
        slate: { 50: '#0b0e13', 100: '#101318', 200: '#1f242c', 300: '#41464f', 400: '#555b65', 500: '#8a909a', 600: '#b4b9c1' },
        known: '#15803d', want: '#b45309', accent: '#24324a', warn: '#b42318', cyan2: '#6b3fd1',
      },
      boxShadow: { glow: '0 4px 18px -4px rgba(36,50,74,.35)' },
    },
  },
  plugins: [],
}
