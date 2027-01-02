// Lantern Street, the made-up group of docs/PROCESS_FLOWS.md 11, as plain data
// with its answers. The shared tests read it, and the API's test and the
// browser check write it through the API. Every figure is made up: nothing
// here is advice on food safety.
//
// Stations and ingredients are names; withIds(doc, stations, takes) puts a
// group's own ids in their place.

export const stations = [
  { name: 'Receiving', type: 'door', colour: 'slate' },
  { name: 'Freezer', type: 'store', colour: 'blue' },
  { name: 'Fridge', type: 'store', colour: 'blue' },
  { name: 'Prep', type: 'work', colour: 'violet' },
  { name: 'Fry', type: 'work', colour: 'teal' },
  { name: 'Grill', type: 'work', colour: 'brown' },
  { name: 'Cold', type: 'work', colour: 'blue' },
  { name: 'Build', type: 'work', colour: 'plum' },
  { name: 'Pass', type: 'pass', colour: 'slate' },
]

let n = 0
const step = (kind, station, words, hands_secs, wait_secs, takes = []) => ({ id: 's' + ++n, kind, station, words, hands_secs, wait_secs, takes, picture: null })
const part = (name, steps, together = false) => ({ id: 'p' + ++n, name, together, steps })

// 11.3. Hands 1:15, clock 6:15: the bun starts at 4:30, so that it is ready with the fish.
export const burger = {
  name: 'Crispy fish burger', kind: 'dish', hands: 75, clock: 375, bunStarts: 270,
  takes: ['Fish fillet', 'Burger bun', 'Lemon mayo', 'Shredded lettuce'],
  doc: { parts: [
    part('The fish', [step('take_out', 'Fry', 'Fish into the basket', 10, 0, ['Fish fillet']), step('cook', 'Fry', 'Fry the fillet', 0, 300), step('rest', 'Fry', 'Drain', 20, 0)]),
    part('The bun', [step('cook', 'Build', 'Toast, cut side down', 0, 60, ['Burger bun'])], true),
    part('Together', [step('assemble', 'Build', 'Sauce, leaf, fish, lid', 30, 0, ['Lemon mayo', 'Shredded lettuce']), step('pass', 'Pass', 'Check with the ticket', 15, 0)]),
  ] },
}

// 11.2. A batch of 4 litres: 6:10 of hands, 36:10 on the clock.
export const mayo = {
  name: 'Lemon mayo', kind: 'prep', hands: 370, clock: 2170, takes: ['Mayonnaise', 'Lemon'],
  doc: { parts: [part('', [
    step('portion', 'Prep', 'Weigh', 120, 0, ['Mayonnaise', 'Lemon']), step('mix', 'Prep', 'Whisk until it holds a line', 120, 0), step('portion', 'Prep', 'Into two tubs', 90, 0),
    step('label', 'Prep', 'Label both', 20, 0), step('put_away', 'Fridge', 'Into the fridge to set', 20, 1800)])] },
}

// 11.2. Goes back to the station it came from: 7:40 of hands, 10:40 on the clock.
export const lettuce = {
  name: 'Shredded lettuce', kind: 'prep', hands: 460, clock: 640, takes: ['Iceberg lettuce'],
  doc: { parts: [part('', [
    step('take_out', 'Fridge', 'Take out', 20, 0, ['Iceberg lettuce']), step('wash', 'Prep', 'Wash and drain', 120, 180), step('cut', 'Prep', 'Shred', 240, 0),
    step('label', 'Prep', 'Box and label', 60, 0), step('put_away', 'Fridge', 'Put away', 20, 0)])] },
}

// 11.3's table, the third dish: three stations at once. Hands 3:05, clock 15:40.
export const plate = {
  name: 'Grilled chicken plate', kind: 'dish', hands: 185, clock: 940, takes: ['Chicken thigh', 'Chips', 'Salad leaves'],
  doc: { parts: [
    part('The chicken', [step('cook', 'Grill', 'Grill the thigh', 30, 690, ['Chicken thigh']), step('rest', 'Grill', 'Rest', 0, 180)]),
    part('The chips', [step('cook', 'Fry', 'Fry', 10, 195, ['Chips']), step('rest', 'Fry', 'Drain and salt', 15, 0)], true),
    part('The salad', [step('assemble', 'Cold', 'Dress the leaves', 90, 0, ['Salad leaves'])], true),
    part('Together', [step('pass', 'Pass', 'Plate and check', 40, 0)]),
  ] },
}

/** The doc with a group's ids: stations { name: id }, takes { name: key }. */
export const withIds = (doc, stationIds, takes) => ({
  parts: doc.parts.map(p => ({ ...p, steps: p.steps.map(({ station, takes: t, ...s }) => ({ ...s, station_id: stationIds[station], takes: t.map(x => takes[x]) })) })),
})
