// src/components/bookings/customerCsv.js
//
// A list of customers pasted as CSV, read into the rows POST /customers/import
// takes: name, email, phone, notes, visits. Email and phone can be either way
// round, as tills and CRMs export both: on each line the one with an @ is the
// email. An address that isn't one would have the whole list refused, so it
// goes in that person's note, as it was written.
// The first row is a heading when its first cell has "name" in it. With a
// heading, columns after the fifth go as `custom` by their heading: the API
// fills the group's own fields whose label is that heading. No React.

const clean = s => (s ?? '').trim().replace(/^"|"$/g, '').trim()
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const cells = line => line.match(/(".*?"|[^,]+|(?<=,)(?=,)|(?<=,)$|^(?=,))/g) ?? []

export function parseCustomers(text) {
  const lines = String(text ?? '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  if (!lines.length) return []
  const headings = cells(lines[0]).map(c => clean(c).replace(/^,/, ''))
  const heading = headings[0]?.toLowerCase().includes('name') ?? false
  return (heading ? lines.slice(1) : lines).map(line => {
    const parts = cells(line)
    const visits = parseInt(clean(parts[4]), 10)
    const two = [clean(parts[1]).replace(/^,$/, ''), clean(parts[2]).replace(/^,$/, '')].filter(Boolean)
    const written = two.find(v => v.includes('@')) ?? null
    const email = written && EMAIL.test(written) ? written : null
    const phone = two.find(v => v !== written && /\d/.test(v)) ?? null
    // What is neither a phone number nor an address that works is kept in the note.
    const other = two.filter(v => v !== email && v !== phone)
    const custom = {}
    if (heading) headings.slice(5).forEach((h, i) => { const v = clean(parts[5 + i]).replace(/^,/, ''); if (h && v) custom[h] = v })
    return {
      name: clean(parts[0]).slice(0, 200),
      email,
      phone: phone && phone.slice(0, 30),
      notes: [clean(parts[3]), ...other].filter(Boolean).join('. ').slice(0, 2000) || null,
      visit_count: isNaN(visits) ? 0 : Math.max(0, visits),
      ...(Object.keys(custom).length ? { custom } : {}),
    }
  }).filter(r => r.name.length > 0)
}
