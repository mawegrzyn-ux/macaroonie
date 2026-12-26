// A customer at a till a person has taken in a practice group: what they want,
// over the till while it is used, and whether the last one got it
// (shared/scene/asking.js).

const say = l => (l.qty > 1 ? l.qty + ' x ' : '') + l.name + (l.mods.length ? ' (' + l.mods.join(', ') + ')' : '')

/** inline: on one line, where the card is over the till and takes from its height. */
export function Wish({ guest, inline = false }) {
  return (
    <div data-testid="scene-wish">
      <p className="text-sm font-semibold">{guest.name} wants</p>
      {inline ? <p className="text-base font-semibold">{guest.lines.map(say).join(', ')}</p> : <ul className="text-base font-semibold space-y-1">{guest.lines.map((l, i) => <li key={i}>{say(l)}</li>)}</ul>}
      <p className="text-sm text-muted-foreground">{guest.type ? guest.type + '. ' : ''}Pays {guest.pays === 'cash' ? 'in cash' : 'by card'}.</p>
    </div>
  )
}

function Told({ guest: { name, served } }) {
  const right = !served.missing.length && !served.extra.length
  return (
    <p className={'rounded-lg px-3 py-2 text-sm ' + (right ? 'bg-green-100 text-green-900' : 'bg-amber-100 text-amber-900')} data-testid="scene-told">
      {right ? `Right: ${name} got what they asked for.` : [
        `Not quite what ${name} asked for.`, served.missing.length > 0 && 'Missing: ' + served.missing.join(', ') + '.', served.extra.length > 0 && 'Not asked for: ' + served.extra.join(', ') + '.',
      ].filter(Boolean).join(' ')}
    </p>
  )
}

/** Over a till in use: the first in line, how many are behind them, and how the last order went. */
export function AtMyTill({ guests, inline }) {
  const waiting = guests.filter(g => !g.served)
  const last = guests.filter(g => g.served).at(-1)
  return (
    <div className="px-4 pb-3 space-y-2" aria-live="polite">
      {last && <Told guest={last} />}
      {waiting.length > 0 ? <Wish guest={waiting[0]} inline={inline} /> : <p className="text-sm text-muted-foreground">Nobody is waiting. The next customer says here what they want.</p>}
      {waiting.length > 1 && <p className="text-sm">{waiting.length - 1} more waiting.</p>}
    </div>
  )
}
