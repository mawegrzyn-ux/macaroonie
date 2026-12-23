// components/website-builder/BlockChanges.jsx
//
// Show changes (website S3 part 3, decision 13): under one changed page in
// the Changes tab's list, its blocks on the live site against what Publish
// would put live, as a plain list by name: "Hero changed", "Gallery added",
// "Opening hours moved up", "FAQ moved into Columns". Which setting changed
// inside a block, and a side by side compare, are not here.
//
// GET /website/tenant-site/publish-changes?ref= (website view) works the
// list out with pageBlockChanges() (shared/blockChanges.js, the compare the
// lock rule and the publish status use); this file only words it, naming
// blocks with blockLabel() as the outline does. With As it is now and As it will be
// (the page's address on the live site and the preview, from the same answer). Loaded with
// React.lazy from publishWindow.jsx, only when someone taps Show changes.

import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, ErrorNote, btnCls } from '@/components/kit'
import { blockLabel } from './blockLabel'
import { pageAddress } from './publishWords'
import { refusalText } from './pages/formParts'

/** A block as the list names it: 'Hero', or '"Summer offer" (Hero)' when it has a name of its own. */
function nameOf(b) {
  const { name, type } = blockLabel(b)
  return type ? '"' + name + '" (' + type + ')' : name
}

/** Where a block went, for a move into, out of or between Columns and Tabs blocks. */
function movedWords(c) {
  if (c.to && !c.from) return 'moved into ' + nameOf(c.to)
  if (c.from && !c.to) return 'moved out of ' + nameOf(c.from)
  return 'moved from ' + nameOf(c.from) + ' to ' + nameOf(c.to)
}

/** Every change as one line, in the order a reader looks for them. */
export function changeLines(blocks) {
  const b = blocks || {}
  return [
    ...(b.added || []).map(x => ({ id: x.id, kind: 'added', text: nameOf(x) + ' added' })),
    ...(b.removed || []).map(x => ({ id: x.id, kind: 'removed', text: nameOf(x) + ' removed' })),
    ...(b.changed || []).map(x => ({ id: x.id, kind: 'changed', text: nameOf(x) + ' changed' })),
    ...(b.moved || []).map(x => ({ id: x.id, kind: 'moved', text: nameOf(x) + ' moved ' + (x.dir === 'up' ? 'up' : 'down') })),
    ...(b.parentChanged || []).map(x => ({ id: x.id, kind: 'moved', text: nameOf(x) + ' ' + movedWords(x) })),
  ]
}

const DOT = { added: 'bg-emerald-600', removed: 'bg-red-600', changed: 'bg-amber-600', moved: 'bg-sky-600' }

/**
 * change: { ref, label } from publish-status. liveUrl / stagingUrl: the two
 * sites' addresses (pageAddress() joins a path to either form). openStaging(e, path):
 * opens a page of the preview through the signed link while it has a password
 * (previewWindow.jsx useOpenPreview), so As it will be goes straight in.
 */
export default function BlockChanges({ change, liveUrl, stagingUrl, openStaging }) {
  const api = useApi()
  const q = useQuery({
    queryKey: ['publish-changes', change.ref],
    queryFn: () => api.get('/website/tenant-site/publish-changes?ref=' + encodeURIComponent(change.ref)),
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  })

  if (q.isLoading) {
    return (
      <p className="text-sm text-muted-foreground inline-flex items-center gap-2 py-1">
        <Loader2 className="w-4 h-4 animate-spin" /> Reading what changed
      </p>
    )
  }
  if (q.isError) {
    return (
      <div className="space-y-2">
        <ErrorNote error={{ message: q.error?.status === 404 ? 'This page is gone: it was deleted since.' : 'Couldn\'t read what changed: ' + refusalText(q.error) }} />
        <Btn onClick={() => q.refetch()} busy={q.isFetching}>Try again</Btn>
      </div>
    )
  }
  const d = q.data
  const lines = changeLines(d.blocks)
  const live = pageAddress(liveUrl, d.live_path)
  const staging = pageAddress(stagingUrl, d.staging_path)
  return (
    <div className="rounded-lg bg-muted px-4 py-3 space-y-3" data-testid="block-changes">
      {lines.length === 0 ? (
        <p className="text-sm" data-testid="block-changes-none">
          Its blocks are the same. What changed is one of its details: its title, its address, what Google shows, or whether it has the header and footer.
        </p>
      ) : (
        <ul className="space-y-1 text-sm">
          {lines.map((l, i) => (
            <li key={l.kind + ':' + l.id + ':' + i} className="flex items-start gap-2" data-testid="block-change">
              <span className={cn('mt-2 w-2 h-2 rounded-full shrink-0', DOT[l.kind])} />
              <span>{l.text}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {live ? (
          <a href={live} target="_blank" rel="noopener" data-testid="block-changes-live" className={btnCls('plain')}>
            As it is now <ExternalLink className="w-4 h-4" />
          </a>
        ) : <span className="text-sm text-muted-foreground">Guests don&apos;t have this page yet.</span>}
        {staging ? (
          <a href={staging} target="_blank" rel="noopener" data-testid="block-changes-staging" onClick={e => openStaging?.(e, d.staging_path)} className={btnCls('plain')}>
            As it will be <ExternalLink className="w-4 h-4" />
          </a>
        ) : <span className="text-sm text-muted-foreground">{stagingUrl ? 'It goes when you publish.' : 'The preview needs a web address first.'}</span>}
      </div>
    </div>
  )
}
