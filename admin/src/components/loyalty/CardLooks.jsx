// Loyalty > Settings > The card: its colours, and the looks members can pick
// for their own card.

import { Gift, Plus } from 'lucide-react'
import { ColourPicker, inkOn } from '@/components/ColourPicker'
import { cn } from '@/lib/utils'
import { Btn, ConfirmDelete, Section, SortableRows, inputCls } from '@/components/kit'
import { MAX_CARD_THEMES, themeColours } from '@shared/loyalty.js'

function cardLook(settings, theme) {
  const byKey = Object.fromEntries(theme.map(t => [t.key, t.hex]))
  const background = settings.card.background || byKey.primary || '#1f2937'
  const text = settings.card.text || inkOn(background)
  const accent = settings.card.accent || byKey.accent || text
  return { background, text, accent }
}

export function CardColours({ settings: s, theme, onChange, canManage }) {
  const look = cardLook(s, theme)
  return (
    <Section title="The card's colours" hint="On the loyalty web app and in Apple and Google Wallet. One not set takes your colour from Brand & theme.">
      <div className="grid md:grid-cols-[1fr_280px] gap-6 items-start">
        <div className="space-y-4">
          <ColourPicker size="touch" label="Background" optional placeholder="Brand colour" value={s.card.background} fallback={look.background}
            onChange={v => onChange({ background: v || null })} disabled={!canManage} testId="loy-card-bg" />
          <ColourPicker size="touch" label="Words" optional placeholder="Automatic" value={s.card.text} fallback={look.text}
            onChange={v => onChange({ text: v || null })} disabled={!canManage} />
          <ColourPicker size="touch" label="Highlights" optional placeholder="Brand accent" value={s.card.accent} fallback={look.accent}
            onChange={v => onChange({ accent: v || null })} disabled={!canManage} />
        </div>
        <div className="rounded-2xl p-4 shadow-sm aspect-[1.6] flex flex-col justify-between" style={{ background: look.background, color: look.text }} data-testid="loy-card-preview">
          <div className="flex items-center justify-between text-sm font-semibold"><span>{s.name}</span><Gift className="w-5 h-5" style={{ color: look.accent }} /></div>
          {s.features.points && <div><div className="text-3xl font-bold tabular-nums" style={{ color: look.accent }}>120</div><div className="text-xs opacity-80">{s.points.label}</div></div>}
          <div className="text-xs opacity-80 tabular-nums">Member 123 456 789</div>
        </div>
      </div>
    </Section>
  )
}

// Looks offered when "Add a look" is pressed, in turn (each can be changed).
const LOOK_PRESETS = [
  { name: 'Midnight', background: '#111827', text: null, accent: '#f59e0b' },
  { name: 'Ocean', background: '#0e7490', text: null, accent: '#fde68a' },
  { name: 'Rose', background: '#fce7f3', text: '#831843', accent: '#db2777' },
  { name: 'Forest', background: '#14532d', text: null, accent: '#bef264' },
  { name: 'Sunshine', background: '#facc15', text: '#1f2937', accent: '#b45309' },
  { name: 'Lavender', background: '#ede9fe', text: '#4c1d95', accent: '#7c3aed' },
  { name: 'Coral', background: '#fb7185', text: null, accent: '#fff7ed' },
  { name: 'Slate', background: '#e2e8f0', text: '#0f172a', accent: '#2563eb' },
]
const newLookId = () => 'look-' + (crypto.randomUUID?.() || String(Math.random()).slice(2)).replace(/[^a-z0-9]/g, '').slice(0, 8)

/**
 * The looks members can pick for their own card (settings.themes, 22 Nov
 * 2026): up to MAX_CARD_THEMES, in order (drag), each a name and the card's
 * colours. A member's pick is kept by the look's id, so a look keeps its id
 * when edited; taking one away puts its members back on the standard look.
 */
export function CardLooks({ themes, onChange, canManage }) {
  const update = (id, patch) => onChange(themes.map(t => (t.id === id ? { ...t, ...patch } : t)))
  const full = themes.length >= MAX_CARD_THEMES
  function add() {
    const used = new Set(themes.map(t => t.name))
    const p = LOOK_PRESETS.find(x => !used.has(x.name)) || LOOK_PRESETS[themes.length % LOOK_PRESETS.length]
    onChange([...themes, { id: newLookId(), ...p }])
  }
  return (
    <Section title="Looks members can pick" hint={'Members choose one for their own card, or keep the colours above. With none here they see no choice.' + (canManage && themes.length > 1 ? ' Drag them into the order members see.' : '')}
      actions={canManage && <Btn onClick={add} disabled={full} data-testid="loy-look-add"><Plus className="w-4 h-4" /> Add a look</Btn>}>
      {full && <p className="text-sm text-muted-foreground">{MAX_CARD_THEMES} looks at most.</p>}
      {!themes.length ? <p className="text-sm text-muted-foreground">No looks yet.</p> : (
        <SortableRows items={themes} locked={!canManage}
          onReorder={ids => onChange(ids.map(id => themes.find(t => t.id === id)))}
          renderItem={t => {
            const c = themeColours(t)
            return (
              <div className="py-2 space-y-3" data-testid="loy-look">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-20 h-12 shrink-0 rounded-lg shadow-sm flex items-end p-1.5 text-sm font-bold" style={{ background: c.background, color: c.text }}>
                    <span style={{ color: c.accent }}>120</span>
                  </span>
                  <input value={t.name} onChange={e => update(t.id, { name: e.target.value.slice(0, 30) })} maxLength={30}
                    aria-label="The look's name" className={cn(inputCls, 'flex-1 min-w-[140px]')} data-testid="loy-look-name" />
                  {canManage && <ConfirmDelete label={'Take away ' + t.name} confirmLabel="Yes, take it away" message="Members who picked it go back to the standard look." onConfirm={() => onChange(themes.filter(x => x.id !== t.id))} />}
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <ColourPicker size="touch" label="Background" value={t.background} onChange={v => v && update(t.id, { background: v })} disabled={!canManage} />
                  <ColourPicker size="touch" label="Words" optional placeholder="Automatic" value={t.text} fallback={c.text} onChange={v => update(t.id, { text: v || null })} disabled={!canManage} />
                  <ColourPicker size="touch" label="Highlights" optional placeholder="Same as words" value={t.accent} fallback={c.accent} onChange={v => update(t.id, { accent: v || null })} disabled={!canManage} />
                </div>
              </div>
            )
          }} />
      )}
    </Section>
  )
}
