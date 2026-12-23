// A menu entry's icon is a lucide name (nav_items.icon, set in the Navigation
// designer): any name works, and one that isn't an icon shows a ring.
import * as LucideIcons from 'lucide-react'

export const resolveIcon = name => LucideIcons[name] || LucideIcons.Circle
