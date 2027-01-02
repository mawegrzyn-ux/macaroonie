// A photo taken on the phone, into Media: made smaller first (a phone's own is
// several megabytes, and everyone who opens the steps loads it). A file this
// browser can't read goes as it is, and the server says what is wrong with it.

import { uploadMedia } from '@/lib/fileDrop'
import { fileProblem } from '@/components/media/mediaWords'

const LONG_SIDE = 1600

async function smaller(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const k = Math.min(1, LONG_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) })
    const g = c.getContext('2d')
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(img, 0, 0, c.width, c.height)
    const blob = await new Promise(done => c.toBlob(done, 'image/jpeg', 0.85))
    return blob ? new File([blob], (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : file
  } catch { return file } finally { URL.revokeObjectURL(url) }
}

/** The photo's address in Media. name: what it is called there; a phone calls every photo the same. */
export async function photoToMedia(api, file, name) {
  const taken = await smaller(file)
  const photo = new File([taken], name.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 120) + (/\.[^.]+$/.exec(taken.name)?.[0] || ''), { type: taken.type })
  const problem = fileProblem(photo, 'image')
  if (problem) throw new Error(problem)
  return (await uploadMedia(api, photo, 'recipes')).url
}
