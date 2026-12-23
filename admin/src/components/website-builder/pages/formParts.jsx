// components/website-builder/pages/formParts.jsx
//
// The Website page's form parts (matches Settings.jsx style): the white card
// with its section-head header, a labelled row, the inputs, the switch, the
// Save bar and the picture field. Moved out of pages/Website.jsx when the
// page builder's pages got their own files (nested pages, 22 Dec 2026), so
// Website.jsx and the page editor and lists here share one copy.
//
// FormRow's label isn't tied to its input: give every input an aria-label
// matching the words shown (docs/claude/areas/website.md).

import { useState, useRef } from 'react'
import { Image as ImageIcon, Loader2, Upload } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { FileDropArea } from '@/components/FileDropArea'
import { Btn, Section, Switch, inputCls } from '@/components/kit'

// The plain parts are the office kit's (components/kit): new code imports them from there.
export const SectionCard = ({ description, action, ...props }) => <Section hint={description} actions={action} {...props} />
export const Toggle = ({ value, ...props }) => <Switch checked={value} {...props} />
export const TextInput = ({ className, ...props }) => <input className={cn(inputCls, className)} {...props} />
export const TextArea = ({ className, ...props }) => <textarea className={cn(inputCls, 'h-auto py-2 min-h-[100px] resize-y', className)} {...props} />

export function FormRow({ label, hint, error, children }) {
  return (
    <div>
      <label className="text-sm font-medium block mb-1">{label}</label>
      {hint && <p className="text-xs text-muted-foreground mb-1.5">{hint}</p>}
      {children}
      {error && <p className="text-xs text-destructive mt-1">{error}</p>}
    </div>
  )
}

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

export function SaveBar({ dirty, onSave, onReset, saving, error }) {
  if (!dirty) return null
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t">
      {error && !saving && (
        <span className="mr-auto text-xs text-destructive">Not saved: {refusalText(error)}</span>
      )}
      <Btn kind="quiet" onClick={onReset}>Reset</Btn>
      <Btn kind="main" busy={saving} onClick={onSave}>{saving ? 'Saving…' : 'Save changes'}</Btn>
    </div>
  )
}

// ── File upload helper ──────────────────────────────────────

export function FileUpload({ kind = 'images', scope = 'shared', accept, onUploaded, label = 'Upload', children }) {
  const api = useApi()
  const inputRef = useRef(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState(null)

  async function handleFiles(files) {
    if (!files?.[0]) return
    setUploading(true); setError(null)
    try {
      // /website/upload also creates a media_items row when kind=images,
      // so every image upload appears in the Media library automatically.
      const res = await api.upload('/website/upload', files[0], { kind, scope })
      onUploaded?.(res)
    } catch (e) {
      setError(e?.body?.error || e.message || 'Upload failed')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div>
      <input
        ref={inputRef} type="file" hidden accept={accept}
        onChange={e => handleFiles(e.target.files)}
      />
      {children
        ? <span onClick={() => inputRef.current?.click()}>{children}</span>
        : (
          <button
            type="button" onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-2 border rounded-md px-3 py-2 text-sm hover:bg-accent min-h-[48px] touch-manipulation disabled:opacity-50"
          >
            {uploading
              ? <Loader2 className="w-4 h-4 animate-spin" />
              : <Upload className="w-4 h-4" />}
            {uploading ? 'Uploading…' : label}
          </button>
        )}
      {error && <p className="text-xs text-destructive mt-1">{error}</p>}
    </div>
  )
}

export function ImageField({ url, kind = 'images', onChange, hint, scope = 'shared', accept = 'image/*' }) {
  const api = useApi()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [dropping, setDropping] = useState(false)
  const [dropError, setDropError] = useState(null)
  // A picture dropped on the field uploads like Upload image does.
  async function onDropFiles(files) {
    setDropping(true); setDropError(null)
    try {
      const res = await api.upload('/website/upload', files[0], { kind, scope })
      onChange(res.url)
    } catch (e) {
      setDropError(e?.body?.error || e.message || 'Upload failed')
    } finally {
      setDropping(false)
    }
  }
  return (
    <FileDropArea onFiles={onDropFiles} onRefused={setDropError} disabled={dropping}>
      {url ? (
        <div className="flex items-center gap-3">
          <img src={url} alt="" draggable={false} className="w-20 h-20 object-cover rounded border" />
          <div className="flex flex-col gap-1.5">
            <FileUpload kind={kind} scope={scope} accept={accept}
              onUploaded={r => onChange(r.url)}
              label="Replace" />
            <button type="button" onClick={() => setPickerOpen(true)}
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline self-start min-h-[48px] touch-manipulation">
              <ImageIcon className="w-3 h-3" /> Choose from library
            </button>
            <button
              type="button" onClick={() => onChange(null)}
              className="text-xs text-destructive hover:underline self-start min-h-[48px] touch-manipulation"
            >Remove</button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 flex-wrap">
          <FileUpload kind={kind} scope={scope} accept={accept}
            onUploaded={r => onChange(r.url)}
            label="Upload image" />
          <span className="text-xs text-muted-foreground">or</span>
          <button type="button" onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-1.5 border rounded-md px-3 py-2 text-sm hover:bg-accent min-h-[48px] touch-manipulation">
            <ImageIcon className="w-4 h-4" /> Choose from library
          </button>
          <span className="text-xs text-muted-foreground">or drop a picture here</span>
        </div>
      )}
      {dropping && <p className="text-xs text-muted-foreground mt-1.5 inline-flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Uploading…</p>}
      {dropError && <p className="text-xs text-destructive mt-1.5">{dropError}</p>}
      {hint && <p className="text-xs text-muted-foreground mt-1.5">{hint}</p>}
      <MediaLibraryModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        mode="picker"
        scope={scope}
        onPick={(pickedUrl) => onChange(pickedUrl)}
      />
    </FileDropArea>
  )
}
