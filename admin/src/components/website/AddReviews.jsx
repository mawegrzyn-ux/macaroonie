// Reviews > Add reviews: type one in, fetch them from Google, or a file.

import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Star, Upload } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, DateButton, ErrorNote, Field, Modal, Note, Pick, Segmented, inputCls } from '@/components/kit'
import { OfficeLink } from './parts'
import { SITES, fetchProblem } from './reviewsWords'

const WAYS = [{ value: 'one', label: 'Type one in' }, { value: 'google', label: 'From Google' }, { value: 'file', label: 'From a file' }]
const HOW_MANY = [50, 100, 200, 500, 1000].map(n => ({ value: n, label: n + ' reviews' }))
const RATINGS = [1, 2, 3, 4, 5].map(n => ({ value: n, label: String(n), icon: Star }))

export function AddReviews({ venues, venueId, onClose, onChanged }) {
  const api = useApi()
  const file = useRef(null)
  const [way, setWay] = useState('one')
  const [venue, setVenue] = useState(venueId)          // '' is the whole group
  const [many, setMany] = useState(200)
  const [today] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [form, setForm] = useState({ platform: 'manual', reviewer_name: '', rating: 5, review_text: '', review_date: today, is_approved: true, is_featured: false })
  const set = patch => setForm(f => ({ ...f, ...patch }))

  const one = useMutation({
    mutationFn: () => api.post('/reviews', { ...form, venue_id: venue || null, review_date: form.review_date + 'T00:00:00Z' }),
    onSuccess: () => { onChanged(); onClose() },
  })
  // Google needs one venue: the one picked, else the first.
  const from = venues.find(v => v.id === venue) || venues[0]
  const google = useMutation({
    mutationFn: () => api.post('/reviews/scrape', { venue_id: from.id, platform: 'google', max_reviews: many }),
    onSuccess: () => { onChanged(); onClose() },
  })
  // The files added while this is open: one of them picked again would add every review twice.
  const [added, setAdded] = useState([])
  const [again, setAgain] = useState(null)   // its name, when that was tried
  const done = added.length > 0
  const csv = useMutation({
    mutationFn: ({ file: f }) => api.upload('/reviews/import-csv?' + (venue ? 'venue_id=' + venue + '&' : '') + 'platform=manual', f),
    onSuccess: (r, { mark }) => { if (r.imported) setAdded(a => [...a, mark]); onChanged() },
  })
  function pickFile(f) {
    const mark = [f.name, f.size, f.lastModified].join('|')
    if (added.includes(mark)) { setAgain(f.name); return }
    setAgain(null)
    csv.mutate({ file: f, mark })
  }
  const busy = one.isPending || google.isPending || csv.isPending
  const typed = way === 'one' && !!(form.review_text.trim() || form.reviewer_name.trim())

  const place = group => venues.length > 1 && (
    <Field label="Which venue is it about?">
      <Pick value={group ? venue : from?.id || ''} onChange={setVenue} label="Venue" className="w-full"
        options={[...(group ? [{ value: '', label: 'The whole group' }] : []), ...venues.map(v => ({ value: v.id, label: v.name }))]} />
    </Field>
  )
  const main = {
    one: <Btn kind="main" busy={one.isPending} disabled={!typed} onClick={() => one.mutate()} data-testid="rv-add-save">Add the review</Btn>,
    google: <Btn kind="main" busy={google.isPending} disabled={!from?.google_place_id} onClick={() => google.mutate()}>Fetch the reviews</Btn>,
    file: <Btn kind={done ? 'plain' : 'main'} busy={csv.isPending} onClick={() => file.current?.click()}><Upload className="w-4 h-4" /> {done ? 'Choose another file' : 'Choose the file'}</Btn>,
  }[way]

  return (
    <Modal title="Add reviews" onClose={onClose} dirty={typed && !one.isSuccess} testid="rv-add"
      footer={<>
        {/* A file is in: what is left to do is to close. */}
        {done && way === 'file' && <Btn kind="main" onClick={onClose} disabled={busy} data-testid="rv-file-close">Done</Btn>}
        {main}
        {!(done && way === 'file') && <Btn onClick={onClose} disabled={busy}>{done ? 'Close' : 'Cancel'}</Btn>}
      </>}>
      <Segmented value={way} options={WAYS} onChange={setWay} label="How" disabled={busy} testid="rv-add-way" />
      {way === 'one' && (
        <>
          {place(true)}
          <Field group label="Stars"><Segmented value={form.rating} options={RATINGS} onChange={rating => set({ rating })} label="Stars" /></Field>
          <Field label="What they said">
            <textarea value={form.review_text} onChange={e => set({ review_text: e.target.value })} rows={4} className={cn(inputCls, 'h-auto py-2')} />
          </Field>
          <Field label="Who said it" hint="Leave it empty and it shows as Anonymous.">
            <input value={form.reviewer_name} onChange={e => set({ reviewer_name: e.target.value })} maxLength={200} placeholder="Jane M." className={inputCls} />
          </Field>
          <div className="flex flex-wrap gap-4">
            <Field label="Where"><Pick value={form.platform} onChange={platform => set({ platform })} options={SITES} label="Where" /></Field>
            <Field group label="When"><DateButton value={form.review_date} max={today} onChange={review_date => set({ review_date })} label="When" /></Field>
          </div>
          <div>
            <Check checked={form.is_approved} onChange={is_approved => set({ is_approved })} label="Show it on the website" />
            <Check checked={form.is_featured} onChange={is_featured => set({ is_featured })} label="Put it before the others" />
          </div>
          <ErrorNote error={one.error} />
        </>
      )}
      {way === 'google' && (
        <>
          {place(false)}
          {from && !from.google_place_id ? (
            <Note className="flex flex-wrap items-center gap-3">
              <span className="flex-1 basis-56">{from.name} isn&apos;t linked to its place on Google yet. Add its Google place on the Venues page first.</span>
              <OfficeLink to="/venues">Venues</OfficeLink>
            </Note>
          ) : (
            <Field label="Fetch up to"><Pick value={many} onChange={v => setMany(Number(v))} options={HOW_MANY} label="How many" /></Field>
          )}
          <p className="text-sm text-muted-foreground">It takes a minute or two, and you can carry on. New reviews wait under To check. Ones you have already are brought up to date.</p>
          {google.error && <ErrorNote error={{ message: fetchProblem(google.error.body?.error || google.error.message) }} />}
        </>
      )}
      {way === 'file' && (
        <>
          {place(true)}
          <p className="text-sm">A spreadsheet saved as CSV, with these titles in its first row:</p>
          <p className="text-sm font-semibold break-words">reviewer_name, rating, review_text, review_date</p>
          <p className="text-sm text-muted-foreground">The rating is 1 to 5. The reviews wait under To check.</p>
          <input ref={file} type="file" accept=".csv,text/csv" className="hidden"
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pickFile(f) }} />
          <ErrorNote error={csv.error} />
          {again && <Note testid="rv-file-again">{again} is added already. Adding it again would show every review twice.</Note>}
          {csv.isSuccess && !csv.isPending && !again && (
            <Note tone="done" testid="rv-file-done">
              {csv.data.imported} {csv.data.imported === 1 ? 'review' : 'reviews'} added.{csv.data.skipped ? ' ' + csv.data.skipped + ' left out, with no rating from 1 to 5.' : ''}
            </Note>
          )}
        </>
      )}
    </Modal>
  )
}
