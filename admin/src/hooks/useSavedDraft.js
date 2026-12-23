// A page's own copy of something saved whole, to change and save: [draft,
// setDraft, savedAs]. A new saved copy takes the draft's place, but for one
// case: something was changed while its save was on the way. Then the draft
// stays, and is not saved yet. savedAs(sent) goes in the save's onSuccess,
// before the answer is put in the query, with the draft as it was sent.
// copy(saved) makes the draft.

import { useEffect, useRef, useState } from 'react'

export function useSavedDraft(saved, copy) {
  const [draft, setDraft] = useState(null)
  const sent = useRef(null)
  useEffect(() => {
    if (!saved) return
    const was = sent.current
    sent.current = null
    setDraft(d => (was && d !== was ? d : copy(saved)))
  }, [saved]) // eslint-disable-line react-hooks/exhaustive-deps
  return [draft, setDraft, was => { sent.current = was }]
}
