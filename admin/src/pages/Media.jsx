// src/pages/Media.jsx
//
// Standalone media library (the menu's Media link). Renders the library as a
// normal page inside AppShell (`inline`), not as a modal; pickers elsewhere
// still open it as a modal. /media?item=<id>&category=<id> opens it at one
// picture (the link on Pepper's picture card).

import { useSearchParams } from 'react-router-dom'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const idOrNull = v => (UUID.test(v || '') ? v : null)

export default function Media() {
  const [params] = useSearchParams()
  const item = idOrNull(params.get('item'))
  const category = idOrNull(params.get('category'))
  // A new link remounts the library at its picture.
  return <MediaLibraryModal key={(item || '') + (category || '')} open inline mode="manager"
    openItem={item} openCategory={item ? category : null} />
}
