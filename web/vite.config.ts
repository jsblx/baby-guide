import { reactRouter } from '@react-router/dev/vite'
import { defineConfig } from 'vite'
import { API_PORT, WEB_PORT } from './scripts/dev-ports.ts'
import { isPreview } from './server/preview-settings.ts'

export default defineConfig(({ command }) => {
  if (command === 'serve' && isPreview(process.env)) {
    throw new Error('A preview is never served by Vite, which asks for no code. Run "node scripts/start.ts".')
  }
  return {
    plugins: [reactRouter()],
    // Finds all packages at the start, so that the first page load needs no reload.
    optimizeDeps: { entries: ['app/**/*.{ts,tsx}', '!app/**/*.server.ts'] },
    server: {
      host: '127.0.0.1',
      port: WEB_PORT,
      strictPort: true,
      proxy: { '/api': { target: `http://127.0.0.1:${API_PORT}` } },
    },
  }
})
