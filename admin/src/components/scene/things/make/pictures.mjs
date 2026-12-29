// Makes the pictures of the store designer's list, ../pictures.webp and
// ../pictures.json, by drawing each thing as the live restaurant does (studio.js).
// Run by hand after a thing is added or looks different: see README.md.
//
//   node pictures.mjs <tools>          a folder with `sharp` in it

import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const need = createRequire(path.resolve(process.argv[2] || '.', 'x.js'))
const sharp = need('sharp')
const HERE = path.dirname(fileURLToPath(import.meta.url))
const ADMIN = path.join(HERE, '../../../../..')
const { createServer } = await import(path.join(ADMIN, 'node_modules/vite/dist/node/index.js'))
const { chromium } = createRequire(import.meta.url)('playwright')

const server = await createServer({
  configFile: false, root: ADMIN, logLevel: 'error', appType: 'custom',
  resolve: { alias: { '@shared': path.join(ADMIN, '../shared'), '@': path.join(ADMIN, 'src') } },
  server: { port: 0, host: '127.0.0.1', hmr: false, fs: { allow: [path.join(ADMIN, '..')] } },
  plugins: [{ name: 'page', configureServer(s) { s.middlewares.use((q, r, next) => { if (q.url !== '/studio.html') return next(); r.setHeader('content-type', 'text/html'); r.end('<!doctype html><script type="module" src="/src/components/scene/things/make/studio.js"></script>') }) } }],
})
await server.listen()
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  page.on('pageerror', e => console.log('page:', e.message))
  page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall')) console.log(m.text().slice(0, 300)) })
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/studio.html`)
  await page.waitForFunction('window.ready', null, { timeout: 60000 })
  const { url, ...head } = await page.evaluate('window.shoot(8)')
  const out = await sharp(Buffer.from(url.split(',')[1], 'base64')).webp({ quality: 84 }).toBuffer()
  fs.writeFileSync(path.join(HERE, '../pictures.webp'), out)
  fs.writeFileSync(path.join(HERE, '../pictures.json'), JSON.stringify(head) + '\n')
  console.log(head.keys.length + ' pictures, ' + Math.round(out.length / 1024) + ' KB')
} finally { await browser.close(); await server.close() }
