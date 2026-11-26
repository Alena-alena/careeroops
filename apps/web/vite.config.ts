import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  // The API port lives in the repo-root .env, next to the API's other settings.
  // The '' prefix loads every variable, not only VITE_*; they stay in this config
  // and never reach the browser bundle
  const env = loadEnv(mode, fileURLToPath(new URL('../..', import.meta.url)), '')

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      // fileURLToPath, not .pathname: keeps spaces and Windows drive letters intact
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      // The page calls /api on its own origin and Vite forwards it to Nest:
      // no CORS, and the same relative URLs work later behind one domain
      proxy: { '/api': `http://localhost:${env.PORT || 3000}` },
    },
  }
})
