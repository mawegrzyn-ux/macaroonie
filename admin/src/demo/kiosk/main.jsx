// src/demo/kiosk/main.jsx
//
// The kiosk designer demo (macaroonie.com/try/kiosk, framed by the page; the
// build is vite.demo.config.js, entry demo-kiosk.html). The office's real
// kiosk designer (pages/KioskDesigner.jsx) with its real panels, media
// picker and theme maker, inside the providers it needs, without Auth0: the
// demo build swaps src/lib/api.js for demoApi.js, which answers its routes
// from the demo's own data and keeps saves in this browser (demoStore.js).
// Its preview is the real kiosk app in demo mode (pos/src/kiosk/demo), which
// gets the menu from this page (bridge.js) and the design from the
// designer, as the office's preview does.

import React from 'react'
import ReactDOM from 'react-dom/client'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { installDropGuard } from '@/lib/fileDrop'
import KioskDesigner from '@/pages/KioskDesigner'
import { LeaveGuardProvider, useLeaveGuardRoot } from '@/components/layout/leaveGuard'
import { getDemo } from './demoStore.js'
import { startKioskBridge } from './bridge.js'
import { picturesReady } from './demoPictures.js'
import { DemoBar, DemoDesigns } from './DemoShell.jsx'
import PhoneDemo, { usePhone } from './PhoneDemo.jsx'
import '@/index.css'

if (navigator.maxTouchPoints > 0) document.documentElement.setAttribute('data-touch', '')
// The card headers' accent: Harbour & Co's.
document.documentElement.style.setProperty('--site-accent', '#0b5d7a')
document.documentElement.style.setProperty('--site-accent-soft', 'rgba(11, 93, 122, 0.10)')
installDropGuard()
startKioskBridge()
// The worker that shows the visitor's own pictures (none in a private window: they can't add any there).
picturesReady().catch(() => {})

// The design open last time, else the demo's own.
const start = getDemo().designs.find(d => d.id === getDemo().open) || getDemo().designs[0]

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
})

// A phone gets the kiosk with a few settings (PhoneDemo.jsx): the designer
// and its media picker are made for 1015 px and up.
function Demo() {
  const phone = usePhone()
  // The question before leaving a design that isn't saved, which the office's shell asks there.
  const { ask, question } = useLeaveGuardRoot()
  if (phone) return <PhoneDemo />
  return (
    <LeaveGuardProvider value={ask}>
    <div className="h-full flex flex-col">
      <DemoBar />
      <div className="flex-1 min-h-0">
        <Routes>
          <Route path="/pos/kiosk-designs/:id" element={<KioskDesigner />} />
          <Route path="*" element={<DemoDesigns />} />
        </Routes>
      </div>
    </div>
    {question}
    </LeaveGuardProvider>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/pos/kiosk-designs/' + start.id]}>
        <Demo />
      </MemoryRouter>
    </QueryClientProvider>
  </React.StrictMode>,
)
