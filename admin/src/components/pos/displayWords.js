// The Customer displays page in words. Relative imports only, no React:
// api/test/display-office-words.test.mjs reads this file.

/** The design a display shows: its own pick, else the first one. */
export const displayDesignOf = (designs, device) => designs.find(d => d.id === device?.settings?.display_design_id) || designs[0] || null

/** The till or kiosk it follows; gone: the one picked was taken off since. */
export function displaySource(device, devices) {
  const id = device?.settings?.source_id
  if (!id) return { source: null, gone: false }
  const source = devices.find(d => d.id === id && !d.revoked_at) || null
  return { source, gone: !source }
}

const same = (a, b) => Math.abs(a.width / a.height - b.width / b.height) < 0.02

/** A display's row: whose order it shows, and its design. */
export function displayLines(device, devices, designs) {
  const { source, gone } = displaySource(device, devices)
  const design = displayDesignOf(designs, device)
  return [
    (source ? 'Shows the order on ' + source.name + '.' : gone ? 'The till or kiosk it showed was taken off, so it shows its Welcome page.' : 'On its own: it shows its Welcome page.')
      + ' ' + (design ? 'Design: ' + design.name + '.' : 'The standard design.'),
  ]
}

/** What to put right, or null: its screen is another shape than its design. */
export function shapeNote(device, design) {
  const s = device?.info
  if (!s?.width || !s?.height || !design || same(s, design.design)) return null
  const d = design.design
  const turned = same({ width: s.height, height: s.width }, d)
  return 'Its screen is ' + s.width + ' x ' + s.height + ' and ' + design.name + ' is made for ' + d.width + ' x ' + d.height + ', so it has bars at the sides. '
    + (turned ? 'Turn the display, or turn the design.' : 'Pick a design of its shape, or change the design\'s size.')
}

/** The designer list's sentence. */
export function displayDesignsSentence(n) {
  return !n ? 'No designs yet. A display shows a standard one until you make your own.' : n === 1 ? 'One design. Every customer display shows it.' : n + ' designs. A display shows the one picked in its settings, or the first.'
}
export function shownOn(list, first) {
  if (!list.length) return first ? 'No display shows it yet.' : 'No display shows it. Pick it in a display\'s settings.'
  const names = list.slice(0, 3).map(s => s.name + ' (' + s.venue + ')')
  return 'Shown on ' + names.join(', ') + (list.length > 3 ? ' and ' + (list.length - 3) + ' more' : '') + '.'
}
