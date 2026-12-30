// Works out how light bounces in a room (shared/scene/bounce.js) beside the page,
// which goes on drawing meanwhile. light.js asks it.

import { lightOf } from '@shared/scene/bounce.js'

self.onmessage = ({ data: { id, ...what } }) => {
  const got = lightOf(what)
  self.postMessage({ id, ...got }, got.colours.map(c => c.buffer))
}
