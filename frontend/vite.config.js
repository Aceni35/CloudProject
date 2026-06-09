import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In dev, calls to /api are proxied to the backend container/process so the
// browser sees a single origin (no CORS hassle).
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: process.env.VITE_PROXY_TARGET || 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
})
