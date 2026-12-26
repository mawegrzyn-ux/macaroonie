// vite.config.js — the till app (docs/POS.md), served on pos.{root}.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // The app registers the service worker itself (src/lib/appUpdate.js),
      // so it can reload into a new copy at a quiet moment.
      injectRegister: false,
      includeAssets: ['till-icon.svg', 'till-apple-touch-icon.png'],
      manifest: {
        name: 'Macaroonie Till',
        short_name: 'Till',
        description: 'Macaroonie till: table and counter service',
        theme_color: '#1f2a44',
        background_color: '#eef1f6',
        display: 'fullscreen',
        orientation: 'any',
        scope: '/',
        start_url: '/',
        icons: [
          { src: '/till-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/till-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
          { src: '/till-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // The whole app is cached so the till opens with the internet down.
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        navigateFallback: '/index.html',
        // A kiosk design preview, or a device in the live restaurant (both
        // shown inside the admin), comes from the
        // server, which lets the admin frame it (api/src/routes/posSite.js).
        navigateFallbackDenylist: [/^\/pos-api/, /^\/receipt\//, /^\/hub\/?$/, /^\/android\/?$/, /^\/remote\/?$/, /^\/remote-api/, /^\/ws/, /^\/uploads/, /[?&]kiosk_preview=/, /[?&]kiosk_share=/, /[?&]kitchen_test=/, /[?&]kitchen_live=/, /[?&]seat=/],
        runtimeCaching: [
          { urlPattern: /\/pos-api\//, handler: 'NetworkOnly' },
          // Kiosks: dish photos and the design's fonts stay on the device, so
          // the menu shows at once and still shows when the internet drops.
          // The kiosk loads every picture its menu can show after each menu
          // change (src/kiosk/photos.js), at most MAX_SAVED_PICTURES
          // (shared/kiosk.js): keep maxEntries above that.
          {
            // Same-origin only (uploads under /uploads/): an opaque cross-origin
            // response takes megabytes of the device's storage quota each.
            // Pictures in cloud storage: the next rule.
            urlPattern: ({ request, url }) => request.destination === 'image' && url.origin === self.location.origin,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'kiosk-images', expiration: { maxEntries: 2000, maxAgeSeconds: 365 * 24 * 3600 } },
          },
          // Pictures in cloud storage (another origin): src/kiosk/photos.js
          // saves each into this cache with a CORS request and deletes the
          // ones no longer on the menu. A picture not in it comes from the
          // network and isn't kept (an opaque response has status 0). The
          // storage answers with Vary: Origin, and an <img> sends no Origin.
          {
            urlPattern: ({ request, url }) => request.destination === 'image' && url.origin !== self.location.origin,
            handler: 'CacheFirst',
            options: { cacheName: 'kiosk-cloud-images', cacheableResponse: { statuses: [200] }, matchOptions: { ignoreVary: true } },
          },
          // Kiosk videos (start screen, reach band, banners), on our own
          // address and in cloud storage: src/kiosk/photos.js
          // saves each whole into this cache; a video element asks for parts
          // (Range), sliced out of the saved file. A video not saved plays
          // from the network (a part can't be kept: cacheableResponse 200).
          // A cloud video only when asked for with crossorigin, as the kiosk
          // does for one it saved: a plain one must stay with the network, or
          // the browser stops it for good when the saved copy takes over.
          {
            urlPattern: ({ request, url }) => request.destination === 'video' && (url.origin === self.location.origin || request.mode === 'cors'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'kiosk-videos',
              rangeRequests: true,
              cacheableResponse: { statuses: [200] },
              matchOptions: { ignoreVary: true },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\//,
            handler: 'CacheFirst',
            options: { cacheName: 'kiosk-fonts', expiration: { maxEntries: 40, maxAgeSeconds: 365 * 24 * 3600 } },
          },
          // The group's own fonts (brand fonts, under /uploads/): a file's
          // address changes when it is uploaded again, so once kept it stays.
          {
            urlPattern: ({ request, url }) => request.destination === 'font' && url.origin === self.location.origin,
            handler: 'CacheFirst',
            options: { cacheName: 'kiosk-own-fonts', expiration: { maxEntries: 40, maxAgeSeconds: 365 * 24 * 3600 } },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@shared': path.resolve(__dirname, '../shared'),
    },
  },
  server: {
    port: 5180,
    fs: { allow: [path.resolve(__dirname), path.resolve(__dirname, '../shared')] },
    proxy: {
      '/pos-api': 'http://localhost:3000',
      // Menu photos and kiosk pictures saved as /uploads/... (same origin in production).
      '/uploads': 'http://localhost:3000',
      // The Android app's download (api/src/routes/posSite.js).
      '/android': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
})
