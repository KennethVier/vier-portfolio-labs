import { defineConfig, loadEnv } from 'vite'
import { isProductionDatabaseUrl } from './src/features/business/cloud/environment.ts'
import react from '@vitejs/plugin-react'
import process from 'node:process'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_')
  const liveProjectBuild = process.env.VERCEL_ENV === 'production' &&
    (process.env.VERCEL_PROJECT_ID === 'prj_A1glPZSLRVDlhF4XRwBZJlo0uEc4' ||
      process.env.VERCEL_GIT_COMMIT_REF === 'test/pesopilot-ipad-preview')
  if (liveProjectBuild && env.VITE_BUSINESS_ENV !== 'production')
    throw new Error('The live Business project requires explicit production configuration.')
  if (env.VITE_BUSINESS_ENV === 'production' && !isProductionDatabaseUrl(env.VITE_BUSINESS_DEXIE_URL))
    throw new Error('Business production build requires a distinct, explicitly configured Dexie Cloud URL.')
  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': '/src',
      },
    },
    build: {
      // Retain Vite 5's browser targets rather than raising them on upgrade.
      target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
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
      // Preserve the existing mock lifecycle across the Vitest 5 migration.
      clearMocks: false,
      setupFiles: ['./src/test/setup.js'],
    },
  }
})
