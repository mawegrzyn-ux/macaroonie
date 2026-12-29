// How the 3D pages have a group's own models (docs/RESTAURANT_SCENE.md 23): the API gives
// one only to who is signed in, so the page fetches it for three/models.js.

import { useRef, useState } from 'react'
import { useApi } from '@/lib/api'
import { ownModels } from './three/models.js'

/** Before anything of the page is drawn: called where the page itself is. */
export function useOwnModels() {
  const api = useRef(null)
  api.current = useApi()
  useState(() => ownModels(async id => (await api.current.blob('/scene/models/' + id)).arrayBuffer()))
}
