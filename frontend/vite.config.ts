import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const target = 'http://localhost:8080'
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': target, '/a2a': target, '/ws': { target, ws: true }, '/generated_assets': target },
  },
  build: { outDir: 'dist' },
})
