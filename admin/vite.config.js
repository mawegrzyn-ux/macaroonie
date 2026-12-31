// vite.config.js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Macaroonie',
        short_name: 'Macaroonie',
        description: 'Restaurant table booking management',
        theme_color: '#630812',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'any',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Default precache limit is 2 MiB — the main bundle has grown past
        // that (2.1+ MB as of writing) and the build hard-fails rather than
        // just warning when a precached asset exceeds it. Raised with
        // headroom rather than precisely matched to today's size, since
        // this otherwise silently breaks every future deploy again the
        // next time the bundle grows. Proper fix is code-splitting
        // (rollupOptions.output.manualChunks) — this just unblocks deploys.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        // Do not precache index.html — a stale HTML shell is what made
        // hard-refresh still boot the previous deploy. With no index.html
        // in the precache there can be no navigation fallback either:
        // Workbox throws non-precached-url while the service worker starts,
        // so it never installs. Page loads always come from nginx, which
        // already sends index.html for app routes.
        globPatterns: ['**/*.{js,css,ico,png,svg,woff,woff2}'],
        // The readers of PDFs and 3D models are fetched when somebody opens one (the store designer), not kept on every device.
        // Nor is the Docs page's list of what Pepper can't do (shared/pepperGaps), which only developers open.
        globIgnores: ['**/node_modules/**/*', '**/pdf.*.js', '**/glb-*.js', '**/draco_*.js', '**/PepperGaps-*.js'],
        // Push notices for the Today tasks (migration 262): the push and
        // notification click handlers, a plain file in public/.
        importScripts: ['push-sw.js'],
        navigateFallback: null,
        runtimeCaching: [
          {
            // Never cache API or webhook calls — auth-protected and always dynamic
            urlPattern: /\/api\//,
            handler: 'NetworkOnly',
          },
          {
            // Auth0 endpoints — network only
            urlPattern: /auth0\.com/,
            handler: 'NetworkOnly',
          },
        ],
      },
      devOptions: {
        // Keep SW disabled in dev to avoid intercepting the Vite proxy
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // Code shared with the API (repo-root shared/), e.g. the menu
      // designer's layout renderer, which the print page uses too.
      '@shared': path.resolve(__dirname, '../shared'),
    },
  },
  server: {
    port: 5173,
    fs: { allow: [path.resolve(__dirname), path.resolve(__dirname, '../shared')] },
    proxy: {
      '/api':        'http://localhost:3000',
      '/webhooks':   'http://localhost:3000',
      // Reservations widget iframe rendered inside the page builder canvas
      // (and on the public tenant sites) needs same-origin /reservations/*
      // and /widget-api/* so the canvas iframe just works in dev.
      '/reservations': 'http://localhost:3000',
      '/widget-api':   'http://localhost:3000',
      // The page builder's live block previews (GET /_preview/block) and
      // the public APIs and files the blocks in them call.
      '/_preview':     'http://localhost:3000',
      '/order-api':    'http://localhost:3000',
      '/loyalty-api':  'http://localhost:3000',
      '/ai-api':       'http://localhost:3000',
      '/uploads':      'http://localhost:3000',
      // Live updates and remote access's viewer (the office host passes /ws too).
      '/ws':           { target: 'ws://localhost:3000', ws: true },
    },
  },
})
