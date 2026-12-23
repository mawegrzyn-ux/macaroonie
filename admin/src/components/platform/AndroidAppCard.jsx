// src/components/platform/AndroidAppCard.jsx
//
// Platform page, Macaroonie Player tab (migration 213): the Macaroonie Android
// app's download. A platform admin pastes the newest build's link from
// expo.dev; the server keeps its own copy of the APK (Expo's links change
// with every build and run out), and the setup screens of tills, kitchen
// screens and kiosks offer it at /android. GET/PUT/DELETE /api/platform/android-app.
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Note } from '@/components/kit'
import { failed, KeyTile } from './parts'
import { dayWords, mb } from './platformWords'

const KEY = ['platform-android-app']

export default function AndroidAppCard() {
  const api = useApi()
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: KEY, queryFn: () => api.get('/platform/android-app') })
  const [notice, setNotice] = useState(null)
  const onError = err => setNotice(failed(err))
  const save = useMutation({
    mutationFn: link => api.put('/platform/android-app', { link }),
    onSuccess: res => { qc.setQueryData(KEY, res); setNotice({ tone: 'done', text: `Copied (${mb(res.app.bytes)}). The setup screens offer this one from now on.` }) },
    onError,
  })
  const remove = useMutation({
    mutationFn: () => api.delete('/platform/android-app'),
    onSuccess: res => { qc.setQueryData(KEY, res); setNotice({ tone: 'done', text: 'Removed. The setup screens no longer offer the app.' }) },
    onError,
  })
  const app = data?.app
  return (
    <KeyTile title="Macaroonie Player download" hint="The Android app that tills, kitchen screens and kiosks offer on their setup screens."
      loading={isLoading} error={error} notice={notice} onNotice={setNotice} noticeTestid="android-app-notice" testid="android-app-card"
      box={{
        id: 'android-app-link', type: 'url', label: app ? 'Replace it with a newer build' : 'Add the app', placeholder: 'https://expo.dev/...', button: 'Copy and offer it', busyButton: 'Getting the app',
        help: 'On expo.dev, open the Android internal distribution build and copy its Install or Download link (the address of the build\'s page works too). It must be an APK, not an app bundle for Google Play. The server keeps its own copy, so it still downloads after Expo\'s link runs out. Paste the new link after each build.',
      }}
      save={save} remove={app ? remove : null}
      removing={{ button: 'Stop offering it', title: 'Stop offering the app?', text: 'The copy is removed and the setup screens no longer offer it. Devices that have the app keep it.', yes: 'Yes, stop offering it' }}>
      {app ? (
        <div className="text-sm space-y-2" data-testid="android-app-status">
          <p className="text-base font-semibold break-words">Offered on the setup screens, {mb(app.bytes)}. Copied{app.updated_by ? ' by ' + app.updated_by : ''} on {dayWords(app.updated_at, true)}.</p>
          <p className="text-muted-foreground break-all">From {app.source_url}</p>
          {data.addresses?.length > 0 && (
            <div>
              <p className="text-muted-foreground">It downloads from</p>
              <ul>{data.addresses.map(a => <li key={a}><a href={a} className="inline-flex items-center min-h-[48px] underline break-all touch-manipulation">{a}</a></li>)}</ul>
            </div>
          )}
        </div>
      ) : <Note testid="android-app-status">No app yet, so the setup screens of tills, kitchen screens and kiosks don&apos;t offer it.</Note>}
    </KeyTile>
  )
}
