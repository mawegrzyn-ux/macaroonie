// The Media page and the picture window in words: the sentence under the
// page's name, a file's kind and size, what a file was added for, why one
// can't be added, and what deleting one does. No imports: api/test reads this.

const MB = 1024 * 1024
const PICTURES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon']
export const VIDEO_TYPES = ['video/mp4', 'video/webm']
export const LIMITS = { image: 12 * MB, video: 150 * MB }   // routes/media.js: MAX_BYTES, MAX_VIDEO_BYTES

const s = n => (n === 1 ? '' : 's')
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])

export const isVideo = item => String(item?.mimetype || '').startsWith('video/')

const counts = items => {
  const videos = items.filter(isVideo).length, pictures = items.length - videos
  return [(pictures || !videos) && pictures + ' picture' + s(pictures), videos && videos + ' video' + s(videos)].filter(Boolean)
}
/** "3 pictures", "1 video", "2 pictures and 1 video". */
export const filesWords = items => list(counts(items))

/** A size in words: "84 KB", "2.4 MB". */
export const sizeWords = bytes => (bytes >= MB ? (bytes / MB).toFixed(1).replace(/\.0$/, '') + ' MB' : Math.max(1, Math.round((bytes || 0) / 1024)) + ' KB')

const TYPES = { 'image/jpeg': 'JPG picture', 'image/png': 'PNG picture', 'image/webp': 'WebP picture', 'image/gif': 'GIF picture', 'image/svg+xml': 'SVG picture', 'image/x-icon': 'ICO picture', 'video/mp4': 'MP4 video', 'video/webm': 'WebM video' }
/** "JPG picture, 1200 by 800, 84 KB". */
export const fileWords = item => [TYPES[item.mimetype] || 'File', item.width && item.height ? item.width + ' by ' + item.height : null, item.bytes ? sizeWords(item.bytes) : null].filter(Boolean).join(', ')

/** The sentence under Media: what is there. `more`: only the newest are loaded. */
export function mediaSentence({ items, folders, more }) {
  if (!items) return ' '
  if (!items.length) return 'The pictures and videos for your website, menus, kiosks and screens.'
  return (more ? 'The newest ' : '') + list([...counts(items), ...(folders ? [folders + ' folder' + s(folders)] : [])]) + '.'
}

// ── What a file was added for (media_items.scope) ──────────────
//
// Each picture field uploads with its own word, so its pictures can be found
// again. Any of them can be used anywhere.

const FOR = {
  shared: 'Anywhere', kiosk: 'Kiosks', screens: 'Signage screens', emails: 'Guest emails', recipes: 'Recipes', loyalty: 'Loyalty',
  promotions: 'Promotions', 'order-flows': 'Order prompts', 'print-designs': 'Receipts and tickets', hs_action_log: 'Health and safety',
  'menu:item': 'Dishes', 'menu:section': 'Menu sections', 'menu:option': 'Dish options', 'brand:og': 'Sharing pictures',
}
const BLOCKS = { cta_strip: 'buttons', 'find-us': 'find us', 'hero-logo': 'big picture logo', 'hero-flourish': 'big picture edges', hero: 'big picture', content: 'pages', 'block-background': 'backgrounds' }
/** What a file was added for, in words: 'menu:item' is "Dishes", 'website:hero' is "Website, big picture". */
export function addedFor(scope) {
  if (FOR[scope]) return FOR[scope]
  const [area, ...rest] = String(scope || 'shared').split(':')
  const part = rest.join(' ')
  const plain = w => w.replace(/[_-]+/g, ' ').trim()
  const first = w => w.charAt(0).toUpperCase() + w.slice(1)
  return first(FOR[area] || plain(area)) + (part ? ', ' + (BLOCKS[part] || plain(part)) : '')
}

// ── Adding ─────────────────────────────────────────────────────

/** The word for what a place takes: kind 'image' | 'video' | 'all'. */
export const kindWord = (kind, n = 1) => (kind === 'video' ? 'video' : kind === 'image' ? 'picture' : 'file') + s(n)

// Some systems give .ico files (browser icons) no type.
const typeOf = file => file.type || (/\.ico$/i.test(file.name || '') ? 'image/x-icon' : '')

/** Why a file can't be added, or null. */
export function fileProblem(file, kind = 'all') {
  const type = typeOf(file), video = type.startsWith('video/')
  const pictures = 'A picture is a JPG, PNG, WebP, GIF, SVG or ICO file.'
  if (kind === 'image' && video) return 'It is a video, and a picture goes here.'
  if (kind === 'video' && !video) return 'It isn\'t a video. A video is an MP4 or WebM file.'
  if (video ? !VIDEO_TYPES.includes(type) : !PICTURES.includes(type)) {
    if (/hei[cf]/i.test(type + (file.name || ''))) return 'It is an iPhone photo file (HEIC), which websites can\'t show. Save it as a JPG first.'
    return video ? 'A video is an MP4 or WebM file.' : kind === 'image' ? pictures : pictures.slice(0, -1) + ', a video an MP4 or WebM.'
  }
  const most = LIMITS[video ? 'video' : 'image']
  if (file.size > most) return 'It is ' + sizeWords(file.size) + '. A ' + (video ? 'video' : 'picture') + ' can be ' + sizeWords(most) + ' at most.'
  return null
}

/** Why an upload failed, in words that say what to do. */
export const notUploaded = e => 'Not uploaded. ' + (e?.body?.error || (e?.status ? e.message : null) || 'Check the internet connection and try again.')

/** The question when a file like one that is there is added. `existing`: the ones found. */
export function duplicateWords(file, existing, hash) {
  const same = existing.find(e => hash && e.hash === hash)
  if (same) return { title: 'You have this one already', text: same.filename === file.name ? file.name + ' is in Media.' : 'It is in Media as ' + same.filename + '.', same }
  return { title: 'There is already a ' + file.name, text: 'It has the same name and is a different ' + (typeOf(file).startsWith('video/') ? 'video' : 'picture') + '.', same: null }
}

// ── Taking away ────────────────────────────────────────────────

/** What deleting files does. */
export const deleteWords = n => (n === 1 ? 'It goes' : 'They go') + ' from every page, menu, kiosk and screen that shows ' + (n === 1 ? 'it' : 'them') + ', your live website too. This can\'t be undone.'

/** What deleting a folder does. `n`: the files in it. */
export const folderDeleteWords = n => (n ? (n === 1 ? 'The file in it stays' : 'The ' + n + ' files in it stay') + ' in Media, in no folder.' : 'It is empty.')
  + ' A gallery on the website that shows this folder will have no pictures.'

// ── Cropping ───────────────────────────────────────────────────

/** The shapes a picture can be cropped to. null: the picture's own. */
export const SHAPES = [
  { key: 'own', label: 'As it is', value: null },
  { key: '1:1', label: 'Square', value: 1 },
  { key: '4:3', label: '4 to 3', value: 4 / 3 },
  { key: '3:2', label: '3 to 2', value: 3 / 2 },
  { key: '16:9', label: 'Wide, 16 to 9', value: 16 / 9 },
  { key: '9:16', label: 'Tall, 9 to 16', value: 9 / 16 },
]
