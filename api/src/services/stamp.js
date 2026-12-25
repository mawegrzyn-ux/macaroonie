// src/services/stamp.js
//
// A short fingerprint of what somebody was shown (a count's differences, a
// period's figures, the lines on one of Pepper's cards), so the change they
// then ask for can be refused when it is no longer that. Give it plain data in
// a fixed order: rows sorted by id, figures rounded. It holds nothing readable
// and is never a security token.

import { createHash } from 'node:crypto'

export const stampOf = v => createHash('sha256').update(JSON.stringify(v ?? null)).digest('hex').slice(0, 24)
