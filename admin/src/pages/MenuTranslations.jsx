// src/pages/MenuTranslations.jsx
//
// Menus > Translations (/menus/translations, migration 172): every word a
// self-order kiosk can show (sections, dishes, combo steps, option groups,
// order types, allergens and dietary tags, the allergen notice, words typed
// in kiosk designs, the kiosk's own words) next to its translation in the
// language picked. A word with no translation shows on the kiosk as written;
// the kiosk's own words and the 14 allergens already come in every language
// (shown as hints) and can be changed. Claude can fill a first draft of the
// missing ones (POST /menus/translations/ai): suggestions are marked and
// nothing is saved until Save (PUT /menus/translations sends only the words
// changed; an emptied box removes the translation). Changes need Menus
// manage; reading is open.

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Loader2, Search, Sparkles, Square } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { inRole } from '@/components/InRole'
import { translationSentence } from '@/components/menus/menuWords'
import { Btn, Check, Chip, ErrorNote, Note, PageHeader, Pick, SaveRow, Segmented, ViewOnly, errorText, inputCls } from '@/components/kit'

const BIG = 250 // rows: with more, only the first group starts open

const Row = memo(function Row({ s, value, hint, suggested, changed, onChange }) {
  const long = s.text.length > 60
  const Box = long ? 'textarea' : 'input'
  return (
    <div className="grid sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-1 px-4 py-2.5" data-testid="tr-row" data-key={s.key}>
      <div className="min-w-0 self-center">
        <p className="text-sm font-medium break-words">{s.text}</p>
        <p className="text-xs text-muted-foreground truncate">{s.context}</p>
      </div>
      <div className="min-w-0 flex items-center gap-2">
        <Box value={value} onChange={e => onChange(s.key, e.target.value)} placeholder={hint || 'Shows as written'}
          aria-label={'Translation of ' + s.text} rows={long ? 2 : undefined} maxLength={2000}
          className={cn(inputCls, long && 'h-auto py-2 resize-y', suggested && 'border-amber-400 bg-amber-50')} />
        {suggested ? <Chip tone="due">Check it</Chip> : changed && <Chip>Changed</Chip>}
      </div>
    </div>
  )
})

function MenuTranslations() {
  const api = useApi()
  const qc = useQueryClient()
  const perm = usePermission('menus')
  const { canManage } = perm
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const wanted = params.get('lang') || ''
  const { data, isLoading, error } = useQuery({
    queryKey: ['menu-translations', wanted],
    queryFn: () => api.get('/menus/translations' + (wanted ? '?lang=' + wanted : '')),
  })
  const lang = data?.lang
  const saved = data?.texts || {}

  // Edits for this language: key -> text ('' = remove). Suggested: filled by Claude, not edited yet.
  const [draft, setDraft] = useState({})
  const [suggested, setSuggested] = useState(() => new Set())
  const [ai, setAi] = useState(null) // { running, filled, left, error }: the suggestions being asked for
  const asking = useRef(0) // which asking is on: another language, or leaving, ends it
  useEffect(() => {
    setDraft({})
    setSuggested(new Set())
    setAi(null)
    return () => { asking.current++ }
  }, [lang])
  const onChange = useCallback((key, text) => {
    setDraft(d => ({ ...d, [key]: text }))
    setSuggested(s => { if (!s.has(key)) return s; const n = new Set(s); n.delete(key); return n })
  }, [])
  const changes = useMemo(() => Object.fromEntries(Object.entries(draft)
    .filter(([k, v]) => (v || '').trim() !== (saved[k] || ''))), [draft, saved])
  const dirty = Object.keys(changes).length > 0

  const [search, setSearch] = useState('')
  const [missingOnly, setMissingOnly] = useState(false)
  const [group, setGroup] = useState('')
  const [closed, setClosed] = useState(null) // Set of closed groups (null = the default)

  const sources = data?.sources || []
  const valueOf = k => draft[k] ?? saved[k] ?? ''
  const groups = useMemo(() => {
    const out = new Map()
    for (const s of sources) {
      if (!out.has(s.group)) out.set(s.group, [])
      out.get(s.group).push(s)
    }
    return [...out.entries()].map(([name, rows]) => ({ name, rows }))
  }, [sources])
  const done = s => !!(valueOf(s.key).trim() || data?.builtin?.[s.key])
  const total = sources.length
  const translated = sources.filter(done).length
  const q = search.trim().toLowerCase()
  const shown = groups
    .filter(g => !group || g.name === group)
    .map(g => ({
      ...g,
      rows: g.rows.filter(s => (!missingOnly || !done(s))
        && (!q || s.text.toLowerCase().includes(q) || s.context.toLowerCase().includes(q) || valueOf(s.key).toLowerCase().includes(q))),
    }))
    .filter(g => g.rows.length)
  const isClosed = name => !q && (closed ? closed.has(name) : total > BIG && name !== groups[0]?.name)
  const toggleGroup = name => setClosed(c => {
    const n = new Set(c || groups.filter(g => total > BIG && g.name !== groups[0]?.name).map(g => g.name))
    if (n.has(name)) n.delete(name); else n.add(name)
    return n
  })

  const save = useMutation({
    mutationFn: ({ lang, texts }) => api.put('/menus/translations', { lang, texts }),
    onSuccess: (_, { wanted, texts }) => {
      // Show the saved words straight away, then reload.
      qc.setQueryData(['menu-translations', wanted], old => {
        if (!old) return old
        const next = { ...old.texts }
        for (const [k, v] of Object.entries(texts)) { if ((v || '').trim()) next[k] = v.trim(); else delete next[k] }
        return { ...old, texts: next }
      })
      // What was typed while it saved stays.
      setDraft(d => Object.fromEntries(Object.entries(d).filter(([k, v]) => !(k in texts) || texts[k] !== v)))
      setSuggested(new Set())
      qc.invalidateQueries({ queryKey: ['menu-translations'] })
    },
  })

  // Claude's first draft of the missing words, a batch at a time, into the draft.
  const stop = useRef(false)
  async function suggest() {
    const mine = ++asking.current
    stop.current = false
    setAi({ running: true, filled: 0, left: null, error: null })
    const skip = new Set(Object.entries(draft).filter(([, v]) => (v || '').trim()).map(([k]) => k))
    let filled = 0
    try {
      for (let round = 0; round < 25 && !stop.current; round++) {
        const res = await api.post('/menus/translations/ai', { lang, source: data.source, skip: [...skip] })
        if (mine !== asking.current) return // its words are for the language that was on the page
        const got = Object.entries(res.texts || {}).filter(([k, v]) => v && !skip.has(k))
        if (got.length) {
          setDraft(d => ({ ...d, ...Object.fromEntries(got) }))
          setSuggested(s => new Set([...s, ...got.map(([k]) => k)]))
        }
        got.forEach(([k]) => skip.add(k))
        filled += got.length
        setAi({ running: true, filled, left: res.left, error: null })
        if (!res.left || !got.length) break
      }
      setAi(a => ({ ...a, running: false }))
    } catch (e) {
      if (mine === asking.current) setAi({ running: false, filled, left: null, error: errorText(e) })
    }
  }

  // Another language drops what is typed in this one, so it asks first.
  const pickLang = code => { if (code !== lang) leave(() => setParams({ lang: code }, { replace: true })) }

  const langName = code => data?.languages?.find(l => l.code === code)?.name || code
  const missingCount = total - translated
  const count = Object.keys(changes).length

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Menu translations" says={data ? translationSentence(translated, total, langName(lang)) : ' '}>
        <ViewOnly perm={perm} />
        {canManage && data?.ai && (ai?.running
          ? <Btn onClick={() => { stop.current = true }}><Square className="w-4 h-4" /> Stop, {ai.filled} so far</Btn>
          : missingCount > 0 && <Btn kind="main" onClick={suggest} data-testid="tr-ai"><Sparkles className="w-4 h-4" /> Suggest the missing ones</Btn>)}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-5xl space-y-5">
          <ErrorNote error={error} />
          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}
          {data && (
            <>
              <div className="space-y-2">
                <Segmented className="flex-wrap" value={lang} label="Translate into" onChange={pickLang}
                  options={data.languages.filter(l => l.code !== data.source).map(l => ({ value: l.code, label: l.name, testid: 'tr-lang' }))} />
                <p className="text-sm text-muted-foreground">
                  {'Kiosks show your menu in the guest\'s language. It is written in ' + langName(data.source) + '. ' + offered(data)}
                </p>
              </div>
              <div className="sticky top-0 z-10 bg-background py-2 space-y-2">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <label className="relative flex-1 min-w-[200px]">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a dish or a word" aria-label="Find a dish or a word" className={cn(inputCls, 'pl-9')} />
                  </label>
                  <Pick value={group} label="Part of the menu" onChange={setGroup} className="max-w-[220px]"
                    options={[{ value: '', label: 'Everything' }, ...groups.map(g => ({ value: g.name, label: g.name }))]} />
                  <Check checked={missingOnly} onChange={setMissingOnly} label="Only the missing ones" />
                </div>
                {canManage && (dirty || save.isPending || save.isSuccess || save.error) && (
                  <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate({ lang, wanted, texts: changes })} disabled={!!ai?.running} label={count ? 'Save ' + count + (count === 1 ? ' change' : ' changes') : 'Save'} testid="tr-save">
                    {dirty && <Btn onClick={() => { setDraft({}); setSuggested(new Set()) }}>Undo the changes</Btn>}
                  </SaveRow>
                )}
                {ai && !ai.running && !ai.error && ai.filled > 0 && (
                  <Note testid="tr-ai-note">
                    {ai.filled + (ai.filled === 1 ? ' translation is' : ' translations are') + ' suggested, marked Check it. Read them, change any that are wrong, then Save.'}
                    {ai.left ? ' ' + ai.left + ' more are left: tap Suggest again.' : ''}
                  </Note>
                )}
                {ai?.error && <Note tone="late">{ai.error}</Note>}
              </div>
              <div className="space-y-3">
                {shown.map(g => {
                  const open = !isClosed(g.name)
                  const gDone = g.rows.filter(done).length
                  return (
                    <section key={g.name} className="rounded-xl border overflow-hidden" data-testid="tr-group" data-group={g.name}>
                      {/* kit-ok: a heading that opens its part */}
                      <button type="button" onClick={() => toggleGroup(g.name)} aria-expanded={open}
                        className="w-full flex items-center gap-3 px-4 min-h-[56px] text-left touch-manipulation">
                        <span className="flex-1 min-w-0 text-base font-extrabold break-words">{g.name}</span>
                        <span className="text-sm text-muted-foreground shrink-0">{gDone === g.rows.length ? 'All done' : g.rows.length - gDone + ' missing'}</span>
                        {open ? <ChevronDown className="w-4 h-4 shrink-0" /> : <ChevronRight className="w-4 h-4 shrink-0" />}
                      </button>
                      {open && (
                        <ReadOnlyFieldset disabled={!canManage}>
                          <div className="divide-y bg-background">
                            {g.rows.map(s => (
                              <Row key={s.key} s={s} value={valueOf(s.key)} hint={data.builtin?.[s.key] || null}
                                suggested={suggested.has(s.key)} changed={s.key in changes && !suggested.has(s.key)} onChange={onChange} />
                            ))}
                          </div>
                        </ReadOnlyFieldset>
                      )}
                    </section>
                  )
                })}
                {total > 0 && !shown.length && <p className="text-sm text-muted-foreground">{missingOnly && !q ? 'Nothing is missing here.' : 'Nothing matches.'}</p>}
              </div>
              <p className="text-sm text-muted-foreground">
                {'The kiosk\'s own words (Pay, Add to order) and the 14 allergens come in every language already: they show grey, and typing over one changes it.'}
                {!data.ai && ' Suggestions need the assistant switched on for your group.'}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// Which languages guests can choose now.
function offered(data) {
  const on = data.languages.filter(l => l.on_a_kiosk && l.code !== data.source).map(l => l.name)
  if (!data.designs) return 'No kiosk has other languages yet: a kiosk design picks them.'
  return on.length ? 'Guests can choose ' + on.join(', ') + ' now, picked on the kiosk designs.' : 'No kiosk design offers another language yet.'
}

export default inRole('menus', 'Menu translations', MenuTranslations)
