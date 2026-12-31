// Beside "Choose a picture" in the store designer's picture windows: one that is in
// Media already, such as the logo. It is read into this browser as a file, so the
// window goes on as with one from the computer.

import { useState } from 'react'
import { Images } from 'lucide-react'
import { Btn } from '@/components/kit'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'

/** A Media picture as a file. Not from the browser's cache: what the library showed was kept without leave to be read. */
async function fileOf(url, item) {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(String(res.status))
  const blob = await res.blob()
  return new File([blob], item?.filename || 'Picture', { type: blob.type || item?.mimetype || '' })
}

export function FromMedia({ onFiles, onRefused, disabled, testid }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  async function pick(url, item) {
    onRefused(null)
    setBusy(true)
    try { onFiles([await fileOf(url, item)]) } catch { onRefused('That picture couldn\'t be opened from Media. Try again, or choose the file itself.') } finally { setBusy(false) }
  }
  return (
    <>
      <Btn disabled={disabled} busy={busy} onClick={() => setOpen(true)} data-testid={testid}><Images className="h-4 w-4" />From Media</Btn>
      {open && <MediaLibraryModal open mode="picker" kind="image" scope="shared" onPick={pick} onClose={() => setOpen(false)} />}
    </>
  )
}
