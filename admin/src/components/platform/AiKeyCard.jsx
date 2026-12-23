// src/components/platform/AiKeyCard.jsx
//
// Platform page, AI usage tab (migration 149): the Anthropic API key the AI
// chats use. Saving checks the key with Anthropic first; the key is never
// sent back, only where it comes from and its last four characters. A saved
// key wins over ANTHROPIC_API_KEY in the server's .env; removing it goes
// back to that. GET/PUT/DELETE /api/ai/platform/key, POST .../key/test.
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Note } from '@/components/kit'
import { checkNotice, failed, KeyTile } from './parts'
import { savedWords } from './platformWords'

const AI_KEYS = [['ai-platform-key'], ['ai-platform'], ['ai-status'], ['ai-settings']]

export default function AiKeyCard() {
  const api = useApi()
  const qc = useQueryClient()
  const { data: info, isLoading, error } = useQuery({ queryKey: ['ai-platform-key'], queryFn: () => api.get('/ai/platform/key') })
  const [notice, setNotice] = useState(null)
  const refresh = () => AI_KEYS.forEach(queryKey => qc.invalidateQueries({ queryKey }))
  const onError = err => setNotice(failed(err))

  const save = useMutation({
    mutationFn: key => api.put('/ai/platform/key', { api_key: key }),
    onSuccess: res => {
      setNotice(res.warning ? { tone: 'due', text: res.warning } : { tone: 'done', text: 'Key checked with Anthropic and saved. The chats use it from now on.' })
      refresh()
    },
    onError,
  })
  const check = useMutation({ mutationFn: () => api.post('/ai/platform/key/test', {}), onSuccess: res => setNotice(checkNotice(res)), onError })
  const remove = useMutation({
    mutationFn: () => api.delete('/ai/platform/key'),
    onSuccess: res => {
      setNotice(res.source === 'env'
        ? { tone: 'done', text: 'Saved key removed. The chats use the key in the server\'s .env file again.' }
        : { tone: 'due', text: 'Saved key removed. There is no key now, so the chats are off.' })
      refresh()
    },
    onError,
  })

  return (
    <KeyTile title="Anthropic API key" hint="Pepper's chats run on it, for every restaurant group." loading={isLoading} error={error} notice={notice} onNotice={setNotice} testid="ai-key"
      box={{
        id: 'ai-key-input', label: info?.source ? 'Replace the key' : 'Add a key', placeholder: 'sk-ant-...',
        help: 'Make one in the Anthropic Console, under Settings, API keys. It is checked with Anthropic before it is saved, and never shown again here.',
      }}
      save={save} check={info?.source ? check : null} checkLabel="Check the key now" remove={info?.source === 'platform' ? remove : null}
      removing={{
        button: 'Remove the saved key', title: 'Remove the saved key?', yes: 'Yes, remove it',
        text: info?.env_hint ? 'The chats go back to the key in the server\'s .env file, ending ' + info.env_hint + '.' : 'There is no key in the server\'s .env file, so Pepper\'s chats stop for every group.',
      }}>
      <KeyStatus info={info} />
    </KeyTile>
  )
}

function KeyStatus({ info }) {
  if (!info?.source) return <Note>No key, so the AI chats are off. The connectors for AI apps still work.</Note>
  return (
    <div className="text-sm space-y-1">
      {info.source === 'platform'
        ? <p className="text-base font-semibold break-words">{savedWords(info.saved)}</p>
        : <><p className="text-base font-semibold">From the server&apos;s .env file, ending {info.env_hint}.</p>
          <p className="text-muted-foreground">Save a key here to change it without touching the server.</p></>}
      {info.source === 'platform' && info.env_hint && (
        <p className="text-muted-foreground">The server&apos;s .env file has one too, ending {info.env_hint}. The one saved here is used.</p>
      )}
      <p className="text-muted-foreground">
        {info.fast_model
          ? <>Chats start on <span className="font-mono">{info.fast_model}</span> and move to <span className="font-mono">{info.model}</span> for files, big jobs and long chats.</>
          : <>Chats run on <span className="font-mono">{info.model}</span>.</>}
      </p>
    </div>
  )
}
