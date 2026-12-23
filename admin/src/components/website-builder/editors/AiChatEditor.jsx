// Editor for the AI chat block (migration 148): the booking chat on the
// website. See api/src/views/site/blocks/ai_chat.eta. Whether the chat
// answers at all is the group's "Chat on your website" switch on the
// Pepper page, not a block setting.
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Choice, ColourRow, Elsewhere, Line, Off, Words } from './parts'

export function useAiSettings() {
  const api = useApi()
  return useQuery({ queryKey: ['ai-settings'], queryFn: () => api.get('/ai/settings'), staleTime: 30_000, retry: false })
}

export function AiChatEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const { data: ai } = useAiSettings()
  const mode = data.mode === 'launcher' ? 'launcher' : 'inline'
  const off = ai && (!ai.settings?.guest_chat_enabled || !ai.chat_configured)
  return (
    <div className="space-y-4">
      {off && (
        <Off>
          {ai.chat_configured
            ? 'Guests don\'t see this block: the chat on your website is switched off.'
            : 'Guests don\'t see this block: the chat isn\'t set up yet. Ask Macaroonie support.'}
          {ai.chat_configured && <span className="block"><Elsewhere to="/ai">Switch the chat on</Elsewhere></span>}
        </Off>
      )}
      <Choice label="Where it shows" value={mode} onChange={set('mode')}
        hint={mode === 'launcher' ? 'A round button in the corner of the screen opens the chat. Use one on a page.' : 'The chat sits in the page, where you put the block.'}
        options={[['inline', 'In the page'], ['launcher', 'Behind a button']]} />
      <Line label="Heading" value={data.heading} onChange={set('heading')} placeholder="Chat with us" />
      <Words label="Words under it" rows={2} value={data.intro} onChange={set('intro')} />
      {mode === 'launcher' && <Line label="Words on the button" value={data.button_text} onChange={set('button_text')} placeholder="Chat with us" />}
      <ColourRow label="Colour" required value={data.accent || 'primary'} onChange={set('accent')} />
    </div>
  )
}
