// src/components/platform/WeatherKeyCard.jsx
//
// Platform page, Services tab (22 Nov 2026): the Open-Meteo key for the Local
// info weather captures. Open-Meteo's free API is for non-commercial use;
// with a paid plan's key saved here the captures use Open-Meteo's customer
// hosts. Saving checks the key with Open-Meteo first; the key is never sent
// back, only its last four characters. GET/PUT/DELETE /api/platform/weather-key.
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Note } from '@/components/kit'
import { failed, KeyTile } from './parts'
import { savedWords } from './platformWords'

export default function WeatherKeyCard() {
  const api = useApi()
  const qc = useQueryClient()
  const { data: info, isLoading, error } = useQuery({ queryKey: ['platform-weather-key'], queryFn: () => api.get('/platform/weather-key') })
  const [notice, setNotice] = useState(null)
  const done = (res, text) => { qc.setQueryData(['platform-weather-key'], res); setNotice({ tone: 'done', text }) }
  const onError = err => setNotice(failed(err))

  const save = useMutation({
    mutationFn: key => api.put('/platform/weather-key', { api_key: key }),
    onSuccess: res => done(res, 'Key checked with Open-Meteo and saved. The next weather captures use it.'), onError,
  })
  const remove = useMutation({
    mutationFn: () => api.delete('/platform/weather-key'),
    onSuccess: res => done(res, 'Key removed. The weather captures use Open-Meteo\'s free service again.'), onError,
  })

  return (
    <KeyTile title="Weather key (Open-Meteo)" hint="For the weather in Local info." loading={isLoading} error={error} notice={notice} onNotice={setNotice} testid="weather-key-card"
      box={{
        id: 'weather-key-input', label: info?.saved ? 'Replace the key' : 'Add a key',
        help: 'From your Open-Meteo account. It is checked with one small call before it is saved, and never shown again here.',
      }}
      save={save} remove={info?.saved ? remove : null}
      removing={{ button: 'Remove the saved key', title: 'Remove the saved key?', text: 'The weather goes back to Open-Meteo\'s free service, which is for non-commercial use.', yes: 'Yes, remove it' }}>
      {info?.saved ? (
        <p className="text-base font-semibold break-words" data-testid="weather-key-saved">{savedWords(info.saved)} <span className="font-normal text-sm text-muted-foreground">The weather comes from Open-Meteo&apos;s paid service.</span></p>
      ) : (
        <Note testid="weather-key-none">No key: the weather comes from Open-Meteo&apos;s free service, which is for non-commercial use. Take a paid plan before real customers rely on it, and save its key here.</Note>
      )}
    </KeyTile>
  )
}
