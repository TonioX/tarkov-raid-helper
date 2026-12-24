import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // GitHub Pages serves the site from /<repository>/.
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
})
