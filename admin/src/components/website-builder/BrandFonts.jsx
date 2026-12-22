// components/website-builder/BrandFonts.jsx (website)
//
// Your fonts, on Brand & theme (brand fonts, 22 Dec 2026; migration 377;
// shared/brandFonts.js): the group's own font files, one per weight and
// style of a family, uploaded here and offered at the top of every font list
// (FontPicker, through useBrandFonts()). Upload is its own explicit step
// (design rule 5): a family's name, its weight and style, the file and the
// licence tick, then Upload. Removing a file asks first (design rule 6).
// Website Manage uploads and removes; anyone who sees Brand & theme sees the
// list. The API's rules are routes/brandFonts.js.

import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Trash2, Upload } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn } from '@/lib/utils'
import {
  BRAND_FONT_LIMITS, FONT_FORMATS, FONT_WEIGHT_LIST, WEIGHT_NAMES, familyProblem, faceLabel,
} from '@shared/brandFonts.js'
import { useBrandFonts } from './useBrandFonts'

const ACCEPT = '.woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf'
const EMPTY_FORM = { family: '', weight: 400, style: 'normal', licence: false }
const kb = n => (n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB')

export function BrandFontsCard() {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('website')
  const { fonts, families, isLoading } = useBrandFonts()
  const [form, setForm] = useState(EMPTY_FORM)
  const [file, setFile] = useState(null)
  const [error, setError] = useState(null)
  const [confirm, setConfirm] = useState(null)   // the id of the file asked about
  const [done, setDone] = useState(null)         // the face just uploaded, for the line after Upload
  const input = useRef(null)

  const upload = useMutation({
    mutationFn: () => api.upload('/website/fonts', file, {
      family: form.family.trim(), weight: form.weight, style: form.style, licence: form.licence ? 'yes' : 'no',
    }),
    onMutate: () => { setError(null); setDone(null) },
    onSuccess: row => {
      qc.invalidateQueries({ queryKey: ['brand-fonts'] })
      setDone(row?.family ? faceLabel(row) : null)
      // The next file is often the same family's next weight: keep the name.
      setForm(f => ({ ...EMPTY_FORM, family: f.family, licence: f.licence }))
      setFile(null)
      if (input.current) input.current.value = ''
    },
    onError: e => setError(e?.body?.error || e?.message || 'The font couldn\'t be uploaded. Try again.'),
  })
  const remove = useMutation({
    mutationFn: id => api.delete('/website/fonts/' + id),
    onSuccess: () => { setConfirm(null); qc.invalidateQueries({ queryKey: ['brand-fonts'] }) },
    onError: e => setError(e?.body?.error || e?.message || 'The font couldn\'t be removed. Try again.'),
  })

  const nameProblem = form.family.trim() ? familyProblem(form.family) : null
  const full = fonts.length >= BRAND_FONT_LIMITS.files
  const tooBig = file && file.size > BRAND_FONT_LIMITS.bytes
  const ready = !!form.family.trim() && !nameProblem && !!file && !tooBig && form.licence && !full

  return (
    <div className="bg-background border rounded-xl overflow-hidden" data-testid="brand-fonts">
      <div className="px-5 py-3 section-head">
        <h2 className="text-sm font-semibold">Your fonts</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          Your brand&apos;s own fonts. They show first in the font lists of the website, the booking widget, kiosks,
          menu screens, printed menus and gift vouchers, and guest emails can use them. Upload one file for each
          weight and style you use (Regular, Bold, Italic ...).
        </p>
      </div>
      <div className="p-5 space-y-5">
        {isLoading ? (
          <div className="flex items-center text-sm text-muted-foreground gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading</div>
        ) : families.length === 0 ? (
          <p className="text-sm text-muted-foreground">No fonts of your own yet.</p>
        ) : (
          <div className="space-y-3">
            {families.map(family => (
              <div key={family} className="border rounded-lg p-3 space-y-2" data-testid="brand-font-family">
                <p className="text-xl" style={{ fontFamily: '"' + family + '", sans-serif' }}>{family}</p>
                <div className="flex flex-wrap gap-2">
                  {fonts.filter(f => f.family === family).map(f => (
                    <div key={f.id} className="inline-flex items-center gap-2 border rounded-md pl-3 text-sm" data-testid="brand-font-face">
                      <span style={{ fontFamily: '"' + family + '", sans-serif', fontWeight: f.weight, fontStyle: f.style }}>
                        {(WEIGHT_NAMES[f.weight] || f.weight) + (f.style === 'italic' ? ' italic' : '')}
                      </span>
                      <span className="text-xs text-muted-foreground">{FONT_FORMATS[f.format]?.label} {kb(f.bytes)}</span>
                      {canManage && (confirm === f.id ? (
                        <span className="inline-flex items-center gap-1 pr-1">
                          <span className="text-xs">Remove {faceLabel(f)}?</span>
                          <button type="button" onClick={() => remove.mutate(f.id)} disabled={remove.isPending}
                            data-testid="brand-font-remove-yes"
                            className="min-h-[48px] px-3 rounded-md bg-destructive text-destructive-foreground text-xs font-medium touch-manipulation disabled:opacity-50">
                            {remove.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Yes, remove'}
                          </button>
                          <button type="button" onClick={() => setConfirm(null)}
                            className="min-h-[48px] px-3 rounded-md border text-xs touch-manipulation">No</button>
                        </span>
                      ) : (
                        <button type="button" onClick={() => setConfirm(f.id)} aria-label={'Remove ' + faceLabel(f)}
                          data-testid="brand-font-remove"
                          className="w-12 h-12 inline-flex items-center justify-center rounded-md hover:bg-accent touch-manipulation">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              Removing a file changes words in that weight and style to a standard font everywhere at once, your live
              website too.
            </p>
          </div>
        )}

        {canManage && (
          <div className="border-t pt-4 space-y-3" data-testid="brand-font-upload">
            <p className="text-sm font-medium">Upload a font</p>
            {full ? (
              <p className="text-sm text-muted-foreground">
                You have {BRAND_FONT_LIMITS.files} font files, the most a group can have: remove one to upload another.
              </p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="block text-sm sm:col-span-1">
                    <span className="font-medium block mb-1">Font name</span>
                    <input value={form.family} list="brand-font-families" maxLength={60}
                      onChange={e => setForm(f => ({ ...f, family: e.target.value }))}
                      placeholder="For example: Acme Sans" data-testid="brand-font-family-input"
                      className="w-full border rounded-md px-3 py-2 text-sm bg-background min-h-[48px] touch-manipulation" />
                    <datalist id="brand-font-families">{families.map(f => <option key={f} value={f} />)}</datalist>
                  </label>
                  <label className="block text-sm">
                    <span className="font-medium block mb-1">Weight</span>
                    <select value={form.weight} onChange={e => setForm(f => ({ ...f, weight: Number(e.target.value) }))}
                      className="w-full border rounded-md px-3 py-2 text-sm bg-background min-h-[48px] touch-manipulation">
                      {FONT_WEIGHT_LIST.map(w => <option key={w} value={w}>{WEIGHT_NAMES[w]} ({w})</option>)}
                    </select>
                  </label>
                  <div className="text-sm">
                    <span className="font-medium block mb-1">Style</span>
                    <div className="inline-flex border rounded-md overflow-hidden" role="group" aria-label="Style">
                      {[['normal', 'Normal'], ['italic', 'Italic']].map(([v, label]) => (
                        <button key={v} type="button" onClick={() => setForm(f => ({ ...f, style: v }))} aria-pressed={form.style === v}
                          className={cn('min-h-[48px] px-4 text-sm touch-manipulation border-l first:border-l-0',
                            form.style === v ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-accent')}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                {nameProblem && <p className="text-xs text-destructive">{nameProblem}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => input.current?.click()}
                    className="min-h-[48px] px-3 rounded-md border text-sm hover:bg-accent inline-flex items-center gap-1.5 touch-manipulation">
                    <Upload className="w-4 h-4" /> {file ? 'Choose another file' : 'Choose the font file'}
                  </button>
                  {file && <span className="text-sm">{file.name} ({kb(file.size)})</span>}
                  <input ref={input} type="file" accept={ACCEPT} className="hidden" data-testid="brand-font-file"
                    onChange={e => { setFile(e.target.files?.[0] || null); setError(null) }} />
                </div>
                <p className="text-xs text-muted-foreground">
                  A font file whose name ends .woff2, .woff, .ttf or .otf, 2 MB at most (.woff2 files are the smallest
                  and load quickest). A font that came as a .zip: open the .zip first and upload the files inside.
                </p>
                {tooBig && <p className="text-xs text-destructive">That file is {kb(file.size)}: a font file can be 2 MB at most.</p>}
                <label className="flex items-start gap-2 text-sm min-h-[48px] touch-manipulation cursor-pointer">
                  <input type="checkbox" checked={form.licence} onChange={e => setForm(f => ({ ...f, licence: e.target.checked }))}
                    data-testid="brand-font-licence" className="w-5 h-5 mt-0.5 shrink-0" />
                  <span>
                    We have a licence to use this font on our website, kiosks and menu screens, and in what we print and
                    send. Many fonts bought for use on a computer don&apos;t cover websites or apps: check the licence
                    with whoever sold it.
                  </span>
                </label>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => upload.mutate()} disabled={!ready || upload.isPending}
                    data-testid="brand-font-upload-button"
                    className="min-h-[48px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50 touch-manipulation">
                    {upload.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Upload
                  </button>
                  <span className="text-xs text-muted-foreground">{fonts.length} of {BRAND_FONT_LIMITS.files} files</span>
                </div>
              </>
            )}
          </div>
        )}
        {done && !error && (
          <p className="text-sm" role="status" data-testid="brand-font-done">
            {done} is uploaded. To use it, pick it in a font list (Fonts on this page, or a designer&apos;s) and save there.
          </p>
        )}
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      </div>
    </div>
  )
}
