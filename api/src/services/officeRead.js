// src/services/officeRead.js
//
// Reads a Word, Excel or PowerPoint file someone attached (officeText.js),
// in a worker of its own. The API's processes also serve the tills: a file
// that takes long, or one made to, must not hold them up. The worker has a
// time and a memory limit, and is gone with whatever the file did to it
// (the xlsx library has known faults with files made to harm it).

import { Worker } from 'node:worker_threads'
import { OfficeError } from './officeText.js'

const LIMITS = { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32, stackSizeMb: 4 }
const AT_ONCE = 2
const MS = 20_000

let busy = 0
const waiting = []
const turn = () => new Promise(go => { if (busy < AT_ONCE) { busy += 1; go() } else waiting.push(go) })
const done = () => { const next = waiting.shift(); if (next) next(); else busy -= 1 }

function inWorker(bytes, name, ms) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./officeWorker.js', import.meta.url), {
      workerData: { bytes, name }, resourceLimits: LIMITS, env: {}, execArgv: [], stdout: true, stderr: true,
    })
    const end = (settle, value) => { clearTimeout(timer); worker.terminate(); settle(value) }
    const tooMuch = 'That file is too big to read. Save the part you need as a file of its own, or as a PDF, and attach that.'
    const timer = setTimeout(() => end(reject, new OfficeError(tooMuch)), ms)
    worker.once('message', m => (m.refused ? end(reject, new OfficeError(m.refused)) : end(resolve, m.read)))
    worker.once('error', err => end(reject, Object.assign(
      new OfficeError(err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? tooMuch : 'That file can\'t be read. Save it as a PDF and attach that.'), { cause: err })))
    worker.once('exit', () => end(reject, new OfficeError('That file can\'t be read. Save it as a PDF and attach that.')))
  })
}

/** What a file says: { kind: 'word' | 'excel' | 'powerpoint', media_type, text, cut, pictures }, null when it is none of them; an OfficeError says why not. */
export async function readOfficeFile(buffer, name = '', { ms = MS } = {}) {
  await turn()
  try { return await inWorker(new Uint8Array(buffer), name, ms) } finally { done() }
}
