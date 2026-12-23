// src/components/bookings/customerCsv.js
//
// A list of customers pasted as CSV, read into the rows POST /customers/import
// takes. Two orders of columns, told apart by the first row:
//   name, email, phone, notes, visits     the usual one
//   name, phone, email, notes, visits     as some tills and CRMs export
// The first row is a heading when its first cell has "name" in it. With a
// heading, columns after the fifth go as `custom` by their heading: the API
// fills the group's own fields whose label is that heading. No React.

const clean = s => (s ?? '').trim().replace(/^"|"$/g, '').trim()
const cells = line => line.match(/(".*?"|[^,]+|(?<=,)(?=,)|(?<=,)$|^(?=,))/g) ?? []

export function parseCustomers(text) {
  const lines = String(text ?? '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  if (!lines.length) return []
  const headings = cells(lines[0]).map(c => clean(c).replace(/^,/, ''))
  const first = headings.map(c => c.toLowerCase())
  const heading = first[0]?.includes('name') ?? false
  const phoneFirst = heading && first[1]?.includes('phone') && first[2]?.includes('email')
  return (heading ? lines.slice(1) : lines).map(line => {
    const parts = cells(line)
    const visits = parseInt(clean(parts[4]), 10)
    const [a, b] = [clean(parts[1]) || null, clean(parts[2]) || null]
    const custom = {}
    if (heading) headings.slice(5).forEach((h, i) => { const v = clean(parts[5 + i]).replace(/^,/, ''); if (h && v) custom[h] = v })
    return {
      name: clean(parts[0]),
      email: phoneFirst ? b : a,
      phone: phoneFirst ? a : b,
      notes: clean(parts[3]) || null,
      visit_count: isNaN(visits) ? 0 : Math.max(0, visits),
      ...(Object.keys(custom).length ? { custom } : {}),
    }
  }).filter(r => r.name.length > 0)
}
