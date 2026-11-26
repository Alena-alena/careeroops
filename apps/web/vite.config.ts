import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // fileURLToPath, not .pathname: keeps spaces and Windows drive letters intact
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
})
