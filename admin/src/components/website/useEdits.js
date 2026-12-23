// What a form holds that isn't saved, over the copy that is (brandWords.js).
//
//   const f = useEdits(saved)         saved: { key: value }, flat
//   f.values   what the boxes show
//   f.put(k, v), f.putAll({ k: v })   what was typed or picked
//   f.undo()   back to the saved copy
//   f.dirty    something is different from the saved copy
//   f.kept(x)  after a save that sent x ({ key: value }): what was typed since stays

import { useCallback, useMemo, useRef, useState } from 'react'
import { leftAfter, unsaved, withEdit } from './brandWords'

export function useEdits(saved) {
  const [edits, setEdits] = useState({})
  const now = useRef(saved)
  now.current = saved
  const live = useRef(edits)
  live.current = edits
  const put = useCallback((k, v) => setEdits(e => withEdit(e, now.current, k, v)), [])
  const putAll = useCallback(o => setEdits(e => Object.entries(o).reduce((x, [k, v]) => withEdit(x, now.current, k, v), e)), [])
  const undo = useCallback(() => setEdits({}), [])
  // Returns whether something typed since is left.
  const kept = useCallback(sent => {
    setEdits(e => leftAfter(e, sent))
    return Object.keys(leftAfter(live.current, sent)).length > 0
  }, [])
  const values = useMemo(() => ({ ...saved, ...edits }), [saved, edits])
  return { values, edits, put, putAll, undo, kept, dirty: unsaved(edits, saved) }
}
