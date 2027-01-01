// A process on the clock, worked out from its steps (clockOf()): a row for
// each station, hands in the station's colour and waiting in a light shade of
// it, one above the other where a station has two at once, and under it the
// same in words for bars too short to read.

import { useMemo } from 'react'
import { Section } from '@/components/kit'
import { allSteps, clockOf, stationHex, stepNo, stepTimeText, timeSays, timesOf } from '@shared/work/steps.js'
import { StationTag } from './parts'
import { atOnce, lanesOf, startSays, takesSays } from './workWords'

const STEPS = [10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400]

export function Clock({ doc, stations }) {
  const { bars, secs } = useMemo(() => clockOf(doc), [doc])
  const t = useMemo(() => timesOf(doc), [doc])
  const byId = new Map(stations.map(s => [s.id, s]))
  const words = new Map(allSteps(doc).map(s => [s.id, { no: stepNo(doc, s.id), words: s.words || 'What happens?' }]))
  if (!bars.length) return <p className="text-sm text-muted-foreground">There are no steps to put on a clock yet.</p>
  const long = Math.max(secs, 1)
  const tick = STEPS.find(x => long / x <= 8) || 86400
  const ticks = Array.from({ length: Math.floor(long / tick) + 1 }, (_, i) => i * tick)
  const pct = s => (100 * s) / long + '%'
  const rows = [...new Set(bars.map(b => b.station_id))]
  return (
    <div className="space-y-4" data-testid="work-clock">
      <Section title={secs ? timeSays(t.clock)[0].toUpperCase() + timeSays(t.clock).slice(1) + ' from start to ready' : 'No times yet'}
        hint={t.clock.known ? 'Parts made side by side end together, so the short ones start late.' : 'Some steps have no time yet (dashed), so nobody can say when to start the short parts late.'}>
        <div className="overflow-x-auto">
          <div className="min-w-[620px]">
            <div className="relative h-6 ml-[8.5rem] mr-6 text-xs text-muted-foreground tabular-nums">
              {ticks.map(x => <span key={x} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: pct(x) }}>{stepTimeText(x)}</span>)}
            </div>
            {rows.map(id => {
              const hex = stationHex(byId.get(id)?.colour), mine = bars.filter(b => b.station_id === id)
              const { placed, lanes } = lanesOf(mine, long * 0.045), busy = atOnce(mine)
              return (
                <div key={id || 'none'} className="flex items-center border-t py-2">
                  <span className="w-[8.5rem] shrink-0 pr-2"><StationTag station={byId.get(id)} />{busy > 1 && <span className="block mt-1 text-xs font-medium">{busy} at once</span>}</span>
                  <div className="relative flex-1 mr-6" style={{ height: lanes * 2.5 + 'rem' }}>
                    {ticks.map(x => <span key={x} className="absolute inset-y-0 w-px bg-border" style={{ left: pct(x) }} />)}
                    {placed.map(({ bar: b, lane }) => (
                      <span key={b.step_id} className="absolute h-9 rounded-md overflow-hidden flex items-center min-w-[22px]" data-testid="work-bar"
                        style={{ top: lane * 2.5 + 0.125 + 'rem', left: `min(${pct(b.start)}, calc(100% - 22px))`, width: pct(b.end - b.start), border: `1.5px ${b.known ? 'solid' : 'dashed'} ${hex}`, backgroundColor: b.known || b.end > b.start ? hex + '26' : 'transparent' }}>
                        {!!b.hands && <span className="absolute inset-y-0 left-0" style={{ width: (100 * b.hands) / (b.end - b.start) + '%', backgroundColor: hex }} />}
                        <span className="relative px-1.5 text-xs font-bold tabular-nums" style={{ color: b.hands / Math.max(1, b.end - b.start) > 0.3 ? '#fff' : hex }}>{words.get(b.step_id).no}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Dark is somebody's hands, light is waiting.</p>
      </Section>
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[460px]">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-2 pr-3 font-medium w-8">No.</th><th className="py-2 pr-3 font-medium">Step</th><th className="py-2 pr-3 font-medium">Station</th><th className="py-2 pr-3 font-medium text-right">Starts (min:sec)</th><th className="py-2 font-medium text-right">Takes (min:sec)</th></tr></thead>
          <tbody>
            {bars.map(b => (
              <tr key={b.step_id} className="border-t">
                <td className="py-2.5 pr-3 tabular-nums">{words.get(b.step_id).no}</td>
                <td className="py-2.5 pr-3">{words.get(b.step_id).words}</td>
                <td className="py-2.5 pr-3">{byId.get(b.station_id)?.name || 'No station'}</td>
                <td className="py-2.5 pr-3 text-right tabular-nums">{startSays(b)}</td>
                <td className="py-2.5 text-right tabular-nums">{takesSays(b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
