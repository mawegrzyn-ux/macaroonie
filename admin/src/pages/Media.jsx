// src/pages/Media.jsx
//
// Media (/media): the group's pictures and videos, in folders. The page is
// components/media/MediaLibrary.jsx drawn in place (`inline`); picture fields
// elsewhere open the same files in a window. /media?item=<id>&category=<id>
// opens it at one picture (the link on Pepper's picture card).

import { useSearchParams } from 'react-router-dom'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const idOrNull = v => (UUID.test(v || '') ? v : null)

function Media() {
  const [params] = useSearchParams()
  const item = idOrNull(params.get('item'))
  const category = idOrNull(params.get('category'))
  // A new link opens the page again at its picture.
  return <MediaLibraryModal key={(item || '') + (category || '')} open inline mode="manager"
    openItem={item} openCategory={item ? category : null} />
}

const ForWebsite = inRole('website', 'Media', Media)

// The menu shows it with Website; whoever manages another part that keeps its
// pictures here (menus, screens, kiosks, vouchers, emails) can open it too.
export default function MediaPage() {
  const own = [usePermission('menus'), usePermission('screens'), usePermission('pos_setup'), usePermission('vouchers'), usePermission('email_templates')]
  return own.some(p => p.canManage) ? <Media /> : <ForWebsite />
}
