// Editor for the Questions and answers block (faq): the questions and
// answers, in the order they show. Drag a question by its handle to move it
// (design rule 3). An answer is plain text; a link in it is written
// [words](address), which "Add a link" writes for you (shared/faqBlock.js
// draws it on the site and the canvas).
import { useState } from 'react'
import { Link2 } from 'lucide-react'
import { faqLink } from '@shared/faqBlock.js'
import { Btn } from '@/components/kit'
import { LinkPicker } from '../LinkPicker'
import { Box, Hint, Line, Rows } from './parts'

export function FaqEditor({ data, onChange }) {
  const items = Array.isArray(data.items) ? data.items : []
  const set = (next) => onChange({ ...data, ...next })
  // The question whose Add a link box is open, by place and the number of
  // questions then: closed when the list is reordered or a question added
  // or removed (here, on the canvas or by Undo), so the box (and what is
  // typed in it) never moves under another question.
  const [linkingAt, setLinkingAt] = useState(null)
  const openAt = linkingAt && linkingAt.count === items.length ? linkingAt.at : null

  return (
    <div className="space-y-4">
      <Line label="Heading" value={data.heading} onChange={v => set({ heading: v })} placeholder="None" />
      <Hint>Search engines read the questions and answers too.</Hint>
      <div data-testid="faq-items">
        <Rows items={items} name="question" add="Add a question" fresh={() => ({ q: '', a: '' })} empty="No questions yet."
          onChange={next => { if (next.length !== items.length || next.some((x, i) => x !== items[i] && items.includes(x))) setLinkingAt(null); set({ items: next }) }}
          render={(qa, put, i) => (
            <>
              <Box name={'Question ' + (i + 1)} value={qa.q} onChange={v => put({ ...qa, q: v })} placeholder="Question" className="font-medium" />
              <Box name={'Answer ' + (i + 1)} lines={3} value={qa.a} onChange={v => put({ ...qa, a: v })} placeholder="Answer" />
              {openAt === i
                ? <AddLink onCancel={() => setLinkingAt(null)}
                    onAdd={text => { put({ ...qa, a: (qa.a || '').replace(/\s*$/, '') + ((qa.a || '').trim() ? ' ' : '') + text }); setLinkingAt(null) }} />
                : <Btn kind="quiet" onClick={() => setLinkingAt({ at: i, count: items.length })}><Link2 className="w-4 h-4" /> Add a link</Btn>}
            </>
          )} />
      </div>
    </div>
  )
}

// The words and where they go: added to the end of the answer as
// [words](address).
function AddLink({ onAdd, onCancel }) {
  const [words, setWords] = useState('')
  const [href, setHref] = useState('')
  const text = faqLink(words, href)
  return (
    <div className="rounded-lg bg-muted p-3 space-y-2" data-testid="faq-add-link">
      <Box name="Words to tap, such as our menu" value={words} onChange={setWords} />
      <LinkPicker value={href} onChange={setHref} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="next" disabled={!text} onClick={() => onAdd(text)}>Add it to the answer</Btn>
        <Btn kind="quiet" onClick={onCancel}>Cancel</Btn>
      </div>
    </div>
  )
}
