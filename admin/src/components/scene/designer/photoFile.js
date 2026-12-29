// A photo somebody picks in the store designer, read in the browser: no larger
// than it is worked on, on white where it is see-through.

const SEEN = 1600 // its long side, in points

/** { canvas, points } of a file; throws when this browser can't open it. */
export async function readPhoto(file, most = SEEN) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const k = Math.min(1, most / Math.max(img.naturalWidth, img.naturalHeight))
    const [width, height] = [img.naturalWidth, img.naturalHeight].map(v => Math.max(1, Math.round(v * k)))
    const c = Object.assign(document.createElement('canvas'), { width, height })
    const g = c.getContext('2d', { willReadFrequently: true })
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, width, height)
    g.drawImage(img, 0, 0, width, height)
    return { canvas: c, points: g.getImageData(0, 0, width, height) }
  } finally { URL.revokeObjectURL(url) }
}
export const canvasOf = p => { const c = Object.assign(document.createElement('canvas'), { width: p.width, height: p.height }); c.getContext('2d').putImageData(new ImageData(p.data, p.width, p.height), 0, 0); return c }
export const jpegOf = (c, how = 0.9) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The photo couldn\'t be made ready.'))), 'image/jpeg', how))
/** What is in a file as the API takes it. */
export const base64Of = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob) })
