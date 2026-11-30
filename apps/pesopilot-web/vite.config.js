import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createDevAiProxyPlugin } from './devAiProxy.js'

export default defineConfig({
  plugins: [react(), createDevAiProxyPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    allowedHosts: ['localhost', '127.0.0.1'],
  },
  preview: {
    host: '127.0.0.1',
  },
  resolve: {
    alias: {
      '@': '/src',
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': [
            'react',
            'react-dom',
            'react-router-dom',
          ],
        },
      },
    },
  },
  test: {
    setupFiles: ['./src/test/setup.js'],
  },
})
