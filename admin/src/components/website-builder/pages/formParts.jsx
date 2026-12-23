// components/website-builder/pages/formParts.jsx
//
// What the website's parts and the page builder share that the office kit
// hasn't: a refusal's own reason (refusalText(), inWords()), one file to
// upload and the picture field.

import { useState, useRef } from 'react'
import { Image as ImageIcon, Loader2, Upload } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { FileDropArea } from '@/components/FileDropArea'
import { Btn } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { notUploaded } from '@/components/media/mediaWords'

// Why a save was refused, in words: the API's Zod check answers
// { error: 'Validation error', issues: { field: [reason] } }, and ApiError's
// message is only that error, so a field's own reason ("That subdomain is
// reserved") is read from the issues first.
export function refusalText(err) {
  const issues = err?.body?.issues
  const reason = issues && typeof issues === 'object'
    ? Object.values(issues).flat().find(m => typeof m === 'string' && m) : null
  return reason || err?.message || 'something went wrong'
}

/** A mutation for the kit's SaveRow and ErrorNote, with its refusal in words. */
export const inWords = mutation => (mutation.error ? { ...mutation, error: { message: refusalText(mutation.error) } } : mutation)

// ── A file, and a picture ───────────────────────────────────

/** A button that uploads one file (or `children`, tapped to do the same). What went wrong is said under it. */
export function FileUpload({ kind = 'images', scope = 'shared', accept, onUploaded, label = 'Upload', children }) {
  const api = useApi()
  const inputRef = useRef(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState(null)

  async function handleFiles(files) {
    if (!files?.[0] || uploading) return
    setUploading(true); setError(null)
    try {
      // /website/upload also creates a media_items row when kind=images,
      // so every picture uploaded shows on Media by itself.
      const res = await api.upload('/website/upload', files[0], { kind, scope })
      onUploaded?.(res)
    } catch (e) {
      setError(notUploaded(e))
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div>
      <input ref={inputRef} type="file" hidden accept={accept} onChange={e => handleFiles(e.target.files)} />
      {children
        ? <span onClick={() => inputRef.current?.click()}>{children}</span>
        : <Btn busy={uploading} onClick={() => inputRef.current?.click()}>{!uploading && <Upload className="w-4 h-4" />}{uploading ? 'Uploading' : label}</Btn>}
      {error && <p className="text-xs text-red-700 mt-1" role="alert">{error}</p>}
    </div>
  )
}

/**
 * One picture: Upload a picture, Choose one of yours (the Media window) or
 * drop one here; with one in, Change and Take off. `contain` shows the whole
 * picture (a logo) instead of filling the box.
 */
export function ImageField({ url, kind = 'images', onChange, hint, scope = 'shared', accept = 'image/*', contain = false }) {
  const api = useApi()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [dropping, setDropping] = useState(false)
  const [dropError, setDropError] = useState(null)
  // Take off puts two buttons where it was: the second tap of a double tap opens neither.
  const takenAt = useRef(0)
  const take = v => { setDropError(null); onChange(v) }
  // A picture dropped on the field uploads as Upload a picture does.
  async function onDropFiles(files) {
    setDropping(true); setDropError(null)
    try {
      const res = await api.upload('/website/upload', files[0], { kind, scope })
      take(res.url)
    } catch (e) {
      setDropError(notUploaded(e))
    } finally {
      setDropping(false)
    }
  }
  return (
    <FileDropArea onFiles={onDropFiles} onRefused={setDropError} disabled={dropping}>
      {url ? (
        <div className="flex flex-wrap items-center gap-3">
          <img src={url} alt="" draggable={false} className={cn('w-20 h-20 rounded-lg border bg-muted', contain ? 'object-contain p-1' : 'object-cover')} />
          <Btn onClick={() => setPickerOpen(true)}>Change</Btn>
          <Btn kind="quiet" onClick={() => { takenAt.current = Date.now(); take(null) }}>Take off</Btn>
        </div>
      ) : (
        <div className="flex items-start gap-2 flex-wrap" onClickCapture={e => { if (!answersNow(takenAt.current, Date.now())) { e.preventDefault(); e.stopPropagation() } }}>
          <FileUpload kind={kind} scope={scope} accept={accept} onUploaded={r => take(r.url)} label="Upload a picture" />
          <Btn onClick={() => setPickerOpen(true)}><ImageIcon className="w-4 h-4" /> Choose one of yours</Btn>
          <span className="text-xs text-muted-foreground self-center">or drop one here</span>
        </div>
      )}
      {dropping && <p className="text-xs text-muted-foreground mt-1.5 inline-flex items-center gap-1" role="status"><Loader2 className="w-4 h-4 animate-spin" /> Uploading</p>}
      {dropError && <p className="text-xs text-red-700 mt-1.5" role="alert">{dropError}</p>}
      {hint && <p className="text-xs text-muted-foreground mt-1.5">{hint}</p>}
      <MediaLibraryModal open={pickerOpen} onClose={() => setPickerOpen(false)} mode="picker" scope={scope} onPick={take} />
    </FileDropArea>
  )
}
