import { join } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  build: {
    outDir: 'dist', emptyOutDir: true, target: 'chrome156',
    rolldownOptions: { input: ['index.html', 'browse.html'].map((f) => join(import.meta.dirname, f)) },
  },
})
