// What a screen, a wall or a line of a playlist shows, picked (docs/SIGNAGE.md):
// a board, a picture or a video with no board to design, a playlist or nothing.
// Also where a screen hangs, whose a new board is, and one thing put on every
// screen in a place at once.

import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Film, Image as ImageIcon } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { Btn, ErrorNote, Field, Modal, Note, Pick, Segmented, inputCls } from '@/components/kit'
import { WindowFoot } from '@/components/pos/deviceParts'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { readVideoSeconds } from './shared'
import { placesUsed } from './screenWords'
import { PLACE_MAX, SCREEN_PLACES, samePlace } from '@shared/signage.js'

/** The boards, pictures and videos, and the playlists that can go on a screen at a venue: the group's and its own. */
export const forVenue = (list, venueId) => list.filter(x => !x.venue_id || x.venue_id === venueId)
export const isMedia = d => d?.kind === 'media'

/** Boards, then pictures and videos, as the options of a list. */
export function BoardOptions({ designs, sizes = false }) {
  const words = d => d.name + (sizes && !isMedia(d) ? ` (${d.width} x ${d.height})` : '')
  const [boards, media] = [designs.filter(d => !isMedia(d)), designs.filter(isMedia)]
  if (!media.length) return boards.map(d => <option key={d.id} value={d.id}>{words(d)}</option>)
  return (
    <>
      <optgroup label="Boards">{boards.map(d => <option key={d.id} value={d.id}>{words(d)}</option>)}</optgroup>
      <optgroup label="Pictures and videos">{media.map(d => <option key={d.id} value={d.id}>{words(d)}</option>)}</optgroup>
    </>
  )
}

/**
 * Pick a picture or a video from Media, or add one there, and it is ready to be shown:
 * onMade(design). `size`: the screen's; venueId: one venue's own (a limited person's), else every venue's.
 */
export function MediaButtons({ size, venueId = null, onMade, disabled, words = ['Pick a picture', 'Pick a video'] }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('screens')
  const [open, setOpen] = useState(null) // image | video
  const make = useMutation({
    mutationFn: async ({ url, item, video }) => api.post('/screens/designs/media', {
      name: String(item?.filename || (video ? 'Video' : 'Picture')).replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 120) || 'Picture',
      url, video, duration: video ? await readVideoSeconds(url) : null, width: size.width, height: size.height, venue_id: venueId,
    }),
    onSuccess: async d => { await qc.invalidateQueries({ queryKey: ['screen-designs'] }); onMade(d) },
  })
  if (!canManage) return <p className="text-sm">Someone with Manage on Digital signage can add another picture or video.</p>
  return (
    <>
      <span className="flex flex-wrap gap-2">
        <Btn onClick={() => setOpen('image')} disabled={disabled} busy={make.isPending && !make.variables?.video} data-testid="pick-picture"><ImageIcon className="w-4 h-4" /> {words[0]}</Btn>
        <Btn onClick={() => setOpen('video')} disabled={disabled} busy={make.isPending && make.variables?.video} data-testid="pick-video"><Film className="w-4 h-4" /> {words[1]}</Btn>
      </span>
      <ErrorNote error={make.error} />
      <MediaLibraryModal open={!!open} mode="picker" kind={open || 'image'} scope="screens" onClose={() => setOpen(null)}
        onPick={(url, item) => { make.mutate({ url, item, video: open === 'video' }); setOpen(null) }} />
    </>
  )
}

/** Whether what is made here can only be the venue's own: someone limited to certain venues can't add to the group's. */
export function useLimited() {
  const api = useApi()
  return !!useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 }).data?.venues_limited
}

/** What a screen shows: a board, a picture or a video, a playlist or nothing yet. value: { design_id, playlist_id }. */
export function ContentPicker({ designs: all, playlists: lists, venueId, size, value, onChange }) {
  const [designs, playlists] = [forVenue(all, venueId), forVenue(lists, venueId)]
  const limited = useLimited()
  const [boards, media] = [designs.filter(d => !isMedia(d)), designs.filter(isMedia)]
  const [asked, setAsked] = useState(null) // a kind tapped with nothing picked for it yet
  const design = all.find(d => d.id === value.design_id)
  const kind = asked || (value.playlist_id ? 'playlist' : design ? (isMedia(design) ? 'media' : 'board') : value.design_id ? 'board' : 'none')
  // What each kind had, so looking at another and back changes nothing.
  const had = useRef({})
  if (!asked && kind !== 'none') had.current[kind] = kind === 'playlist' ? { playlist_id: value.playlist_id } : { design_id: value.design_id }
  const pick = v => { setAsked(null); onChange({ design_id: null, playlist_id: null, ...v }) }
  const none = { board: !boards.length, playlist: !playlists.length }
  return (
    <div className="space-y-3">
      <Segmented value={kind} label="What it shows" className="flex-wrap" options={[
        { value: 'board', label: 'A board' }, { value: 'media', label: 'A picture or video' }, { value: 'playlist', label: 'A playlist' }, { value: 'none', label: 'Nothing yet' }]}
        onChange={k => {
          if (k === kind) return
          if (had.current[k]) pick(had.current[k])
          else if (k === 'board' && boards.length) pick({ design_id: boards[0].id })
          else if (k === 'playlist' && playlists.length) pick({ playlist_id: playlists[0].id })
          else if (k === 'none') pick({})
          // Nothing picked yet is nothing: never what the window no longer shows.
          else { pick({}); setAsked(k) }
        }} />
      {asked && none[asked] && <p className="text-sm text-muted-foreground">{asked === 'board' ? 'There are no boards yet. Make one on Boards first.' : 'There are no playlists yet. Make one on Playlists first.'}</p>}
      {kind === 'board' && !asked && <Pick className="w-full" label="Board" value={value.design_id || ''} onChange={v => pick({ design_id: v })}><BoardOptions designs={boards} sizes /></Pick>}
      {kind === 'playlist' && !asked && <Pick className="w-full" label="Playlist" value={value.playlist_id || ''} onChange={v => pick({ playlist_id: v })}
        options={playlists.map(p => ({ value: p.id, label: `${p.name} (${p.items.length} board${p.items.length === 1 ? '' : 's'})` }))} />}
      {kind === 'media' && (
        <div className="space-y-3" data-testid="media-content">
          {media.length > 0 && (
            <Pick className="w-full" label="Picture or video" value={asked ? '' : value.design_id || ''} onChange={v => v && pick({ design_id: v })}>
              {asked && <option value="">One used before</option>}
              {media.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Pick>
          )}
          <MediaButtons size={size} venueId={limited ? venueId : null} onMade={d => pick({ design_id: d.id })} words={media.length ? ['Another picture', 'Another video'] : undefined} />
          <p className="text-sm text-muted-foreground">It fills the screen. For words or a QR code on it, make a board.</p>
        </div>
      )}
    </div>
  )
}

const OTHER = '+'
/** Where a screen hangs: the usual places, those used already, or a word of their own. */
export function PlacePick({ value, onChange, screens = [] }) {
  const known = useMemo(() => [...SCREEN_PLACES, ...placesUsed(screens).filter(p => !SCREEN_PLACES.some(x => samePlace(x, p)))], [screens])
  const at = known.find(p => samePlace(p, value))
  const [own, setOwn] = useState(!!value && !at)
  return (
    <div className="space-y-2">
      <Pick className="w-full" label="Where it hangs" value={own ? OTHER : at || ''} data-testid="place-pick"
        onChange={v => { setOwn(v === OTHER); onChange(v === OTHER ? '' : v || null) }}
        options={[{ value: '', label: 'Not said' }, ...known.map(p => ({ value: p, label: p })), { value: OTHER, label: 'Somewhere else' }]} />
      {own && <input className={inputCls} value={value || ''} maxLength={PLACE_MAX} onChange={e => onChange(e.target.value)} placeholder="e.g. Terrace" aria-label="Where it hangs, in your words" autoFocus />}
    </div>
  )
}

/** Whose a new board or playlist is: every venue's, or this one's own. With one venue there is nothing to ask. */
export function WhosePick({ venues, venueId, value, onChange, what }) {
  const limited = useLimited()
  const name = venues.find(v => v.id === venueId)?.name
  if (venues.length < 2 && !limited) return null
  if (limited) return <p className="text-sm">It is {name || 'this venue'}&apos;s own.</p>
  return (
    <Field group label="Whose is it?" hint={value ? 'Only ' + name + ' can show it, and its manager can change it.' : 'Every venue can show the same ' + what + '.'}>
      <Segmented value={value ? 'own' : 'all'} label="Whose is it" onChange={v => onChange(v === 'own' ? venueId : null)}
        options={[{ value: 'all', label: 'Every venue\'s' }, { value: 'own', label: 'Only ' + (name || 'this venue') + '\'s' }]} />
    </Field>
  )
}

/** Puts one thing on several screens at once: all of them, those in a place, or one (`only`). */
export function ShowWindow({ venueId, venueName, screens, designs, playlists, only = null, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const places = placesUsed(screens)
  const [place, setPlace] = useState('')
  const [content, setContent] = useState(only ? { design_id: only.design_id, playlist_id: only.playlist_id } : { design_id: null, playlist_id: null })
  const asked = only ? [only] : screens.filter(s => !place || samePlace(s.place, place))
  const on = asked.filter(s => !s.wall)
  const save = useMutation({
    mutationFn: () => api.post('/screens/screens/show', { venue_id: venueId, screen_ids: asked.map(s => s.id), ...content }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['screens'] }); onClose() },
  })
  const size = on[0] || { width: 1920, height: 1080 }
  const design = designs.find(d => d.id === content.design_id)
  const picked = content.design_id || content.playlist_id
  // A turned screen is as wide as its TV is tall. A picture fills any screen.
  const wide = s => (s.width >= s.height) !== [90, 270].includes(s.rotation)
  const others = design && !isMedia(design) && on.some(s => wide(s) !== (design.width >= design.height))
  return (
    <Modal title={only ? 'What ' + only.name + ' shows' : 'Show something on several screens' + (venueName ? ' at ' + venueName : '')} onClose={onClose} testid="show-window"
      footer={<WindowFoot label={only ? 'Show it' : 'Show it on ' + on.length + (on.length === 1 ? ' screen' : ' screens')} busy={save.isPending} disabled={!on.length || (!picked && !only)} onSave={() => save.mutate()} onCancel={onClose} error={save.error} testid="show-save" />}>
      {!only && places.length > 0 && (
        <Field label="On which screens">
          <Pick className="w-full" label="On which screens" value={place} onChange={setPlace} data-testid="show-place"
            options={[{ value: '', label: 'All of them (' + screens.length + ')' }, ...places.map(p => ({ value: p, label: p + ' (' + screens.filter(s => samePlace(s.place, p)).length + ')' }))]} />
        </Field>
      )}
      {!only && !places.length && <p className="text-sm">On all {screens.length} screens here. Say where each one hangs in its settings, and you can pick the window or the counter only.</p>}
      <Field group label="What it shows"><ContentPicker designs={designs} playlists={playlists} venueId={venueId} size={size} value={content} onChange={setContent} /></Field>
      {asked.length > on.length && <Note tone="info">{asked.length - on.length === 1 ? 'One of them is' : asked.length - on.length + ' of them are'} part of a wall and {asked.length - on.length === 1 ? 'goes' : 'go'} on showing what the wall does.</Note>}
      {others && <Note tone="due">Some of these screens hang the other way round, so they show it with bars at the sides.</Note>}
    </Modal>
  )
}

