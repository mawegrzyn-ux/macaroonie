// components/website-builder/BrandFonts.jsx (website)
//
// Your fonts, on Brand & theme (brand fonts, 22 Dec 2026; migration 377;
// shared/brandFonts.js): the group's own font files, one per weight and
// style of a family, uploaded here and offered at the top of every font list
// (FontPicker, through useBrandFonts()). Upload is its own explicit step
// (design rule 5): the file, its name, weight and style and the licence tick,
// then Upload. Taking a file off asks first (design rule 6).
// Website Manage uploads and removes; anyone who sees Brand & theme sees the
// list. The API's rules are routes/brandFonts.js.

import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Trash2, Upload } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, Check, ErrorNote, Field, IconBtn, Pick, Section, Segmented, inputCls } from '@/components/kit'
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
  const { fonts, families, isLoading, error: listError } = useBrandFonts()
  const [form, setForm] = useState(EMPTY_FORM)
  const [file, setFile] = useState(null)
  const [asking, setAsking] = useState(null)     // the file asked about
  const [done, setDone] = useState(null)         // the face just uploaded, for the line after Upload
  const input = useRef(null)
  const change = more => { setForm(f => ({ ...f, ...more })); setDone(null); if (!upload.isPending) upload.reset() }

  const upload = useMutation({
    mutationFn: () => api.upload('/website/fonts', file, {
      family: form.family.trim(), weight: form.weight, style: form.style, licence: form.licence ? 'yes' : 'no',
    }),
    onMutate: () => setDone(null),
    onSuccess: row => {
      qc.invalidateQueries({ queryKey: ['brand-fonts'] })
      setDone(row?.family ? faceLabel(row) : null)
      // The next file is often the same family's next weight: keep the name.
      setForm(f => ({ ...EMPTY_FORM, family: f.family, licence: f.licence }))
      setFile(null)
      if (input.current) input.current.value = ''
    },
  })
  const remove = useMutation({
    mutationFn: id => api.delete('/website/fonts/' + id),
    onSuccess: () => { setAsking(null); setDone(null); qc.invalidateQueries({ queryKey: ['brand-fonts'] }) },
  })
  useUnsavedWork(!!file)   // a font chosen and not uploaded

  const nameProblem = form.family.trim() ? familyProblem(form.family) : null
  const full = fonts.length >= BRAND_FONT_LIMITS.files
  const tooBig = file && file.size > BRAND_FONT_LIMITS.bytes
  const left = [!file && 'choose the file', !form.family.trim() && 'give it a name', !form.licence && 'tick the licence'].filter(Boolean)
  const ready = !left.length && !nameProblem && !tooBig && !full

  return (
    <Section title="Your own fonts" testid="brand-fonts"
      hint="Upload your brand's fonts and they come first in every list of fonts: the website, kiosks, signage screens, printed menus, gift vouchers and emails.">
      {isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />
        : listError ? <ErrorNote error={listError} />
          : !families.length && <p className="text-sm text-muted-foreground">No fonts of your own yet.</p>}
      {families.map(family => (
        <div key={family} className="rounded-xl border bg-background p-4 space-y-3" data-testid="brand-font-family">
          <div>
            <p className="text-sm font-semibold">{family}</p>
            <p className="text-xl truncate" style={{ fontFamily: '"' + family + '", sans-serif' }}>Fresh food, made with care. £9.50</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {fonts.filter(f => f.family === family).map(f => (
              <div key={f.id} className="inline-flex items-center gap-2 border rounded-lg pl-3 text-sm min-h-[48px]" data-testid="brand-font-face">
                <span style={{ fontFamily: '"' + family + '", sans-serif', fontWeight: f.weight, fontStyle: f.style }}>
                  {(WEIGHT_NAMES[f.weight] || f.weight) + (f.style === 'italic' ? ' italic' : '')}
                </span>
                <span className={'text-xs text-muted-foreground' + (canManage ? '' : ' pr-3')}>{FONT_FORMATS[f.format]?.label}, {kb(f.bytes)}</span>
                {canManage && <IconBtn icon={Trash2} label={'Take off ' + faceLabel(f)} danger data-testid="brand-font-remove" onClick={() => { remove.reset(); setAsking(f) }} />}
              </div>
            ))}
          </div>
          {asking?.family === family && fonts.some(f => f.id === asking.id) && (
            <Ask key={asking.id} title={'Take off ' + faceLabel(asking) + '?'} yes="Yes, take it off" testid="brand-font-remove"
              text="Words in it change to a standard font everywhere at once, your live website too. This can't be undone, but you can upload it again."
              busy={remove.isPending} error={remove.error} onYes={() => remove.mutate(asking.id)} onNo={() => setAsking(null)} />
          )}
        </div>
      ))}

      {canManage && full && (
        <p className="text-sm text-muted-foreground">You have {BRAND_FONT_LIMITS.files} font files, the most a group can have. Take one off to upload another.</p>
      )}
      {canManage && !full && (
        <div className="space-y-4" data-testid="brand-font-upload">
          <p className="text-base font-extrabold">Upload a font</p>
          <div className="flex flex-wrap items-center gap-3">
            <Btn onClick={() => input.current?.click()} disabled={upload.isPending}><Upload className="w-4 h-4" /> {file ? 'Choose another file' : 'Choose the font file'}</Btn>
            {file && <span className="text-sm break-all">{file.name}, {kb(file.size)}</span>}
            <input ref={input} type="file" accept={ACCEPT} className="hidden" data-testid="brand-font-file"
              onChange={e => { const f = e.target.files?.[0]; if (f) { setFile(f); setDone(null); upload.reset() } }} />
          </div>
          {tooBig && <p className="text-sm text-red-700" role="alert">That file is {kb(file.size)}: a font file can be 2 MB at most.</p>}
          <p className="text-xs text-muted-foreground">
            Its name ends .woff2, .woff, .ttf or .otf, and it is 2 MB at most. If it came as a .zip, open that first and
            choose a file from inside. One file for each weight you use: regular, bold, italic.
          </p>
          <div className="flex flex-wrap gap-4">
            <Field label="Name of the font" error={nameProblem} className="flex-1 min-w-[12rem]">
              <input value={form.family} list="brand-font-families" maxLength={60} onChange={e => change({ family: e.target.value })}
                placeholder="For example: Acme Sans" data-testid="brand-font-family-input" className={inputCls} />
            </Field>
            <datalist id="brand-font-families">{families.map(f => <option key={f} value={f} />)}</datalist>
            <Field label="Weight">
              <Pick value={form.weight} onChange={v => change({ weight: Number(v) })} options={FONT_WEIGHT_LIST.map(w => ({ value: w, label: WEIGHT_NAMES[w] + ' (' + w + ')' }))} />
            </Field>
            <Field group label="Style">
              <Segmented label="Style" value={form.style} onChange={style => change({ style })} options={[{ value: 'normal', label: 'Upright' }, { value: 'italic', label: 'Italic' }]} />
            </Field>
          </div>
          <Check checked={form.licence} onChange={licence => change({ licence })} testid="brand-font-licence"
            label="We have a licence to use this font on our website, kiosks and signage screens, and in what we print and send."
            hint="Many fonts bought for a computer don't cover websites or apps. Whoever sold it can say." />
          <div className="flex flex-wrap items-center gap-3">
            <Btn kind="main" busy={upload.isPending} disabled={!ready} onClick={() => upload.mutate()} data-testid="brand-font-upload-button">Upload the font</Btn>
            {(file || form.family.trim()) && left.length > 0 && !upload.isPending && <span className="text-sm text-muted-foreground">First {left.join(', then ')}.</span>}
            {fonts.length > 0 && <span className="text-xs text-muted-foreground">{fonts.length} of {BRAND_FONT_LIMITS.files} files used</span>}
          </div>
          <ErrorNote error={upload.error} />
        </div>
      )}
      {done && (
        <p className="text-sm text-emerald-700" role="status" data-testid="brand-font-done">
          {done} is uploaded. To use it, pick it in a list of fonts and save there.
        </p>
      )}
    </Section>
  )
}
