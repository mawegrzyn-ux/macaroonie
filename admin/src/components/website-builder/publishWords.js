// components/website-builder/publishWords.js
//
// How the Publish window words a publish (website S3 part 2): when it went
// live, who did it and how; and a page's address on a site (part 3's Show
// changes). Read by the Publish tab's "Last published" line (Website.jsx),
// the History and Preview links tabs and Show changes (each loaded on its
// own), so this file stays small and imports nothing (api/test reads it).
//
// A publish (GET /website/tenant-site/publishes, and publish-status for the
// live one) has how: 'now' | 'scheduled' | 'pepper' | 'put_live' | 'first'
// and by_name: the person (on a shared device, the one who gave their PIN;
// for a scheduled publish, who scheduled it; for Pepper's, the person Pepper
// was helping), or null when not recorded.

const TIME = { hour: '2-digit', minute: '2-digit' }

const dayStart = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime() }

/**
 * "Today 14:05", "Yesterday 09:30", "Tomorrow 12:01", "3 Dec, 09:30",
 * "3 Dec 2025, 09:30". Past and future alike: a link's end and a scheduled
 * publish are ahead, and only the day itself reads as Today.
 */
export function whenLabel(at, now = new Date()) {
  if (!at) return ''
  const d = new Date(at)
  const time = d.toLocaleTimeString('en-GB', TIME)
  // Days back from today: negative for a day still to come.
  const days = Math.round((dayStart(now) - dayStart(d)) / 86_400_000)
  if (days === 0) return 'Today ' + time
  if (days === 1) return 'Yesterday ' + time
  if (days === -1) return 'Tomorrow ' + time
  const date = d.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short',
    ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}),
  })
  return date + ', ' + time
}

/** Who published it and how: "Published now by Sam", "Scheduled by Sam", "Pepper, for Sam", "Put live now by Sam". */
export function publishedBy(p) {
  if (!p) return ''
  const by = p.by_name ? ' by ' + p.by_name : ''
  switch (p.how) {
    case 'pepper':    return 'Pepper, for ' + (p.by_name || 'someone')
    case 'scheduled': return 'Scheduled' + by
    case 'put_live':  return 'Put live now' + by
    case 'first':     return 'Published before history was kept'
    default:          return 'Published now' + by
  }
}

/** "Restored from 3 Dec, 09:30" for a version put back live, else null. */
export function restoredFrom(p) {
  return p?.restored_from_at ? 'Restored from ' + whenLabel(p.restored_from_at) : null
}

/**
 * A page's address on a site: `path` (from the API, starting '/') on the
 * site's address, with or without its trailing slash (staging-access's url
 * has one), so never '//p/...'. null when either is missing.
 */
export function pageAddress(site, path) {
  if (!site || !path) return null
  try { return new URL(path, site).toString() } catch { return null }
}
