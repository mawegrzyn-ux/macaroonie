// src/services/officeWorker.js
//
// The worker officeRead.js starts for one file: reads it and posts what it
// says, or the words for why not. Anything else that goes wrong ends the
// worker, and officeRead.js says the file can't be opened.

import { parentPort, workerData } from 'node:worker_threads'
import { readOffice, OfficeError } from './officeText.js'

let answer
try {
  answer = { read: readOffice(Buffer.from(workerData.bytes), workerData.name) }
} catch (err) {
  if (!(err instanceof OfficeError)) throw err
  answer = { refused: err.message }
}
parentPort.postMessage(answer)
