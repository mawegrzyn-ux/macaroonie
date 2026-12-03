// A second API process for tests of links relayed between processes (the
// API runs as several under PM2): just the WebSocket server, on a free port.
// Run with the same --import as the tests; prints {"port":N} when listening.
import http from 'node:http'
import { attachWss } from '../../src/config/ws.js'

const server = http.createServer()
await new Promise(r => server.listen(0, '127.0.0.1', r))
attachWss(server, async () => { throw new Error('no logins here') })
console.log(JSON.stringify({ port: server.address().port }))
process.on('SIGTERM', () => process.exit(0))
