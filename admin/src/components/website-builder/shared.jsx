// Shared primitives reused by every block editor.
import { useState, useRef } from 'react'
import { useApi } from '@/lib/api'
import { Loader2, Upload, Image as ImageIcon } from 'lucide-react'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { FileDropArea } from '@/components/FileDropArea'
import { cn } from '@/lib/utils'

export function FormRow({ label, hint, children }) {
  // A plain <div>, not <label> — see the matching note on Field in
  // admin/src/components/menus/shared.jsx. Wrapping a composite child
  // (e.g. RichTextEditor, which has its own toolbar <select>) in a
  // native <label> with no htmlFor sends any click inside it to the
  // FIRST labelable control found, not necessarily the one clicked.
  return (
    <div className="block">
      <span className="text-[11px] uppercase font-semibold text-muted-foreground tracking-wide block mb-1">{label}</span>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground mt-1">{hint}</p>}
    </div>
  )
}

// A picture for the website: uploaded through /website/upload (which also
// adds it to the Media library). Used by every picture field and by
// pictures dropped onto the page builder canvas.
// A row of choices, one of them on (aria-pressed), each 48 px to tap.
export function Pills({ value, options, onChange, label }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map(([k, text]) => (
        <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={value === k}
          className={cn('text-sm border rounded-md px-3 min-h-[48px] touch-manipulation',
            value === k ? 'bg-primary/10 border-primary text-primary font-medium' : 'bg-background hover:bg-accent')}>
          {text}
        </button>
      ))}
    </div>
  )
}

// A tick box with its words, the whole row 48 px to tap.
export function Check({ label, checked, onChange }) {
  return (
    <label className="flex items-center gap-2 text-sm min-h-[48px] cursor-pointer touch-manipulation">
      <input type="checkbox" checked={!!checked} onChange={e => onChange(e.target.checked)} className="w-5 h-5" />
      {label}
    </label>
  )
}

export function uploadSiteImage(api, file, scope = 'shared') {
  return api.upload('/website/upload', file, { kind: 'images', scope })
}

export function ImageField({ url, onChange, scope = 'shared' }) {
  const api = useApi()
  const inputRef = useRef(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [uploading, setUploading]   = useState(false)
  const [error, setError]           = useState(null)

  async function handleFiles(files) {
    if (!files?.[0]) return
    setUploading(true)
    setError(null)
    try {
      const res = await uploadSiteImage(api, files[0], scope)
      onChange(res.url)
    } catch (e) {
      setError(e?.body?.error || e.message || 'Upload failed')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <FileDropArea onFiles={handleFiles} onRefused={setError} disabled={uploading}>
      <input ref={inputRef} type="file" accept="image/*" hidden onChange={e => handleFiles(e.target.files)} />
      {url ? (
        <div className="flex items-start gap-2">
          <img src={url} alt="" draggable={false} className="w-16 h-16 object-cover rounded border shrink-0" />
          {/* 48 px buttons, as every touch target (design rule 1). */}
          <div className="flex flex-wrap gap-1.5 text-sm">
            <button type="button" onClick={() => inputRef.current?.click()} disabled={uploading}
              className="inline-flex items-center gap-1.5 border rounded-md px-3 min-h-[48px] text-primary hover:bg-accent touch-manipulation disabled:opacity-50">
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} Replace
            </button>
            <button type="button" onClick={() => setPickerOpen(true)}
              className="inline-flex items-center gap-1.5 border rounded-md px-3 min-h-[48px] text-primary hover:bg-accent touch-manipulation">
              <ImageIcon className="w-3.5 h-3.5" /> Library
            </button>
            <button type="button" onClick={() => onChange(null)}
              className="inline-flex items-center border rounded-md px-3 min-h-[48px] text-destructive hover:bg-destructive/10 touch-manipulation">Remove</button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={() => inputRef.current?.click()} disabled={uploading}
            className="inline-flex items-center gap-1.5 border rounded-md px-3 min-h-[48px] text-sm hover:bg-accent touch-manipulation disabled:opacity-50">
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} Upload
          </button>
          <span className="text-xs text-muted-foreground">or</span>
          <button type="button" onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-1.5 border rounded-md px-3 min-h-[48px] text-sm hover:bg-accent touch-manipulation">
            <ImageIcon className="w-3.5 h-3.5" /> Library
          </button>
          <span className="text-[11px] text-muted-foreground">or drop a picture here</span>
        </div>
      )}
      {error && <p className="text-xs text-destructive mt-1">{error}</p>}
      <MediaLibraryModal open={pickerOpen} onClose={() => setPickerOpen(false)}
        mode="picker" scope={scope} onPick={(picked) => onChange(picked)} />
    </FileDropArea>
  )
}
