// An office address with no page behind it (a mistyped link, a page that has
// moved): it says so and offers the ways on. It was a blank page (outstanding 751).
// A tablet running an old copy of the app gets here from a link to a page that
// is newer than it, so it looks for a newer copy first (lib/newVersion.js).
import { useEffect } from 'react'
import { Compass } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { Btn, EmptyPage, PageHeader, btnCls } from '@/components/kit'
import { useAsk } from '@/components/layout/AskBar'
import { reloadIfNewer } from '@/lib/newVersion'

export default function NotFound() {
  const { pathname } = useLocation()
  const ask = useAsk()
  useEffect(() => { reloadIfNewer() }, [pathname])
  return (
    <div className="h-full overflow-y-auto" data-testid="not-found">
      <PageHeader title="There is no page here" says={'Nothing is at ' + pathname + '. The link may be old or mistyped.'} />
      <div className="p-6 max-w-xl">
        <EmptyPage icon={Compass} title="Where to now?" text="Find the page by its name, or go back to Home.">
          <Btn kind="main" onClick={ask?.openBar}>Find a page</Btn>
          <Link to="/" className={btnCls('plain')}>Go to Home</Link>
        </EmptyPage>
      </div>
    </div>
  )
}
