// src/components/media/PicturePick.jsx
//
// One picture from Media where a row has little room: a small picture that
// opens the window to choose one, takes a picture dropped on it from the
// computer (uploaded to Media with this scope, lib/fileDrop.js), and a small
// cross that takes it off. Used by option group options, combo choices and
// the designers.

import { useRef, useState } from 'react'
import { Image as ImageIcon, Loader2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { uploadMedia } from '@/lib/fileDrop'
import { FileDropArea } from '@/components/FileDropArea'
import { answersNow } from '@/components/kit/rules'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { fileProblem, notUploaded } from '@/components/media/mediaWords'

const SIZES = { sm: 'w-12 h-12', md: 'w-16 h-16', wide: 'w-24 h-14' }

export function PicturePick({ url, onChange, scope = 'shared', size = 'md', contain = false, disabled = false, label = 'picture', testId }) {
  const api = useApi()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const takenAt = useRef(0)   // the second tap of a double tap on the cross opens nothing
  const take = v => { setError(null); onChange(v) }
  async function onFiles(files) {
    const problem = fileProblem(files[0], 'image')
    if (problem) { setError(problem); return }
    setBusy(true)
    setError(null)
    try {
      const item = await uploadMedia(api, files[0], scope)
      take(item.url)
    } catch (e) {
      setError(notUploaded(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="relative inline-flex flex-col shrink-0" data-testid={testId}>
      <FileDropArea onFiles={onFiles} onRefused={setError} disabled={disabled || busy} label="Drop">
        {/* kit-ok: the picture itself is what is tapped */}
        <button type="button" onClick={() => { if (answersNow(takenAt.current, Date.now())) setOpen(true) }} disabled={disabled || busy}
          title={url ? 'Change the ' + label + ' (or drop a picture here)' : 'Choose a ' + label + ', or drop one here'}
          aria-label={url ? 'Change the ' + label : 'Choose a ' + label}
          className={cn(SIZES[size] || SIZES.md, 'rounded-lg border overflow-hidden bg-muted flex items-center justify-center hover:border-primary touch-manipulation disabled:hover:border-border')}>
          {busy
            ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            : url
              ? <img src={url} alt="" draggable={false} className={cn('w-full h-full', contain ? 'object-contain' : 'object-cover')} />
              : <ImageIcon className="w-5 h-5 text-muted-foreground" />}
        </button>
        {url && !disabled && !busy && (
          // kit-ok: a finger-sized target round a small cross on the picture's corner
          <button type="button" onClick={() => { takenAt.current = Date.now(); take(null) }} title={'Take off the ' + label} aria-label={'Take off the ' + label}
            className="absolute -top-6 -right-6 w-12 h-12 flex items-center justify-center bg-transparent touch-manipulation z-20">
            <span className="w-6 h-6 rounded-full bg-background border border-foreground/30 flex items-center justify-center shadow-sm">
              <X className="w-3.5 h-3.5" />
            </span>
          </button>
        )}
      </FileDropArea>
      {error && <span className="text-xs text-red-700 leading-tight max-w-[160px] mt-1" role="alert">{error}</span>}
      {open && (
        <MediaLibraryModal open mode="picker" kind="image" scope={scope} onClose={() => setOpen(false)}
          onPick={picked => { take(picked); setOpen(false) }} />
      )}
    </span>
  )
}
