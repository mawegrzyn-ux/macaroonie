// How we work (migrations 444 and 455): two stations, one with a page of its own, the steps of the prep recipe of
// recipes.mjs, and a process of the group's own.

export const order = 87   // after recipes (85)
export const kinds = { workId: ['work_processes'], workStationId: ['work_stations'] }

export async function fill(ctx) {
  const { mark, ids, step, get, put, post } = ctx
  const list = await step('stations', async () => {
    const now = await get('/api/work/stations')
    return put('/api/work/stations', { version: now.version, stations: [{ name: mark + ' Prep', type: 'work', colour: 'violet' }, { name: mark + ' Fridge', type: 'store', colour: 'blue' }] })
  })
  if (!list) return
  const [prep, fridge] = list.stations.map(s => s.id)
  await step('a station\'s page', async () => {
    const was = await get('/api/work/stations/' + prep)
    return put('/api/work/stations/' + prep, { version: was.version, about: mark + ' cutting and weighing', picture: null, kit: [{ name: mark + ' red board', note: 'Raw meat only' }], always: [mark + ' wash your hands'], never: [] })
  })
  const one = (id, kind, station_id, words, hands_secs, wait_secs = 0, takes = [], picture = null) => ({ id, kind, station_id, words, hands_secs, wait_secs, takes, picture })
  if (ids.prepRecipe) {
    await step('steps of a recipe', async () => {
      const r = await get('/api/work/recipes/' + ids.prepRecipe)
      return put('/api/work/recipes/' + ids.prepRecipe, { version: null, status: 'live', doc: { parts: [{ id: 'p1', name: '', together: false, steps: [
        one('s1', 'mix', prep, mark + ' melt and stir', 120, 300, r.lines.map(l => l.key)), one('s2', 'put_away', fridge, 'Into the fridge', 20)] }] } })
    })
  }
  const own = await step('a process of its own', () => post('/api/work/own', { name: mark + ' Receive a delivery', status: 'draft', doc: { parts: [{ id: 'p1', name: '', together: false, steps: [one('s1', 'put_away', fridge, 'New behind old', null, null)] }] } }))
  if (own) ids.ownProcess = own.work.id
}
