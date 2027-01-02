// A station's own page to read: what it is for, its kit, always and never, and
// what is done there. On the phone, and in the office for someone who can't
// change it. What it says is GET /work/stations/:id.

import { Ban, CheckCheck, ChevronRight } from 'lucide-react'
import { Chip, Section } from '@/components/kit'
import { stepsWords } from '@shared/work/book.js'
import { KIND_WORDS } from './workWords'

const Lines = ({ rows, icon: Icon }) => (
  <ul className="space-y-2">
    {rows.map((r, i) => <li key={i} className="flex items-start gap-2 text-sm"><Icon className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{r}</span></li>)}
  </ul>
)

/** Everything with a step there; tapping one opens it. */
export function DoneHere({ here, onOpen }) {
  return (
    <Section title="What is done here" bodyClass="p-0 space-y-0" testid="station-here">
      {!here.length && <p className="p-4 text-sm text-muted-foreground">No step happens here yet.</p>}
      <div className="divide-y">
        {here.map(w => (
          // kit-ok: the whole row is one tap target
          <button key={w.recipe_id || w.work_id} type="button" onClick={() => onOpen(w)} data-testid="station-work"
            className="w-full min-h-[60px] px-4 py-2.5 flex items-center gap-3 text-left hover:bg-muted office:hover:bg-accent touch-manipulation">
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold break-words">{w.name}</span>
              <span className="block text-sm text-muted-foreground break-words">{[KIND_WORDS[w.kind], stepsWords(w.steps.map(s => s.no))].join(', ')}{w.steps.some(s => s.words) ? ': ' + w.steps.map(s => s.words).filter(Boolean).join('; ') : ''}</span>
            </span>
            {w.status === 'draft' && <Chip tone="due">Draft</Chip>}
            <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
        ))}
      </div>
    </Section>
  )
}

export function StationFacts({ data, onOpen }) {
  const { page, here } = data
  return (
    <div className="space-y-4" data-testid="station-facts">
      {(page.about || page.picture) && (
        <Section title="What it is for">
          {page.about && <p className="text-sm whitespace-pre-wrap break-words">{page.about}</p>}
          {page.picture && <img src={page.picture} alt="" className="w-full max-h-80 object-contain rounded-lg border" />}
        </Section>
      )}
      {!!page.kit.length && (
        <Section title="What you need here">
          <ul className="divide-y">
            {page.kit.map((k, i) => <li key={i} className="py-2 text-sm break-words"><span className="font-semibold">{k.name}</span>{k.note && <span className="text-muted-foreground">: {k.note}</span>}</li>)}
          </ul>
        </Section>
      )}
      {!!page.always.length && <Section title="Always"><Lines rows={page.always} icon={CheckCheck} /></Section>}
      {!!page.never.length && <Section title="Never"><Lines rows={page.never} icon={Ban} /></Section>}
      <DoneHere here={here} onOpen={onOpen} />
    </div>
  )
}
