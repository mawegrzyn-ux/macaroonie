// components/website-builder/BlockChanges.jsx
//
// Show changes (website S3 part 3, decision 13): under one changed page in
// the Publish tab's list, its blocks on the live site against what Publish
// would put live, as a plain list by name: "Hero changed", "Gallery added",
// "Opening hours moved up", "FAQ moved into Columns". Which setting changed
// inside a block, and a side by side compare, are not here.
//
// GET /website/tenant-site/publish-changes?ref= (website view) works the
// list out with pageBlockChanges() (shared/blockChanges.js, the compare the
// lock rule and the publish status use); this file only words it, naming
// blocks with blockLabel() as the outline does. With View live and View
// staging (the page's address on each, from the same answer). Loaded with
// React.lazy from Website.jsx, only when someone taps Show changes.

import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Loader2, Lock } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { blockLabel } from './blockLabel'
import { pageAddress } from './publishWords'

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
 * sites' addresses (pageAddress() joins a path to either form). openStaging(e, path): opens a staging
 * page through the signed link while staging has a password (Website.jsx
 * useOpenStaging), so View staging goes straight in.
 */
export default function BlockChanges({ change, liveUrl, stagingUrl, stagingProtected, openStaging }) {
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
      <p className="text-xs text-muted-foreground inline-flex items-center gap-1.5 py-1">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading the changes…
      </p>
    )
  }
  if (q.isError) {
    return (
      <p className="text-xs text-muted-foreground py-1">
        {q.error?.status === 404
          ? 'This page is no longer on staging or the live site.'
          : "The changes didn't load."}{' '}
        <button type="button" onClick={() => q.refetch()} className="underline min-h-[48px] touch-manipulation">Try again</button>
      </p>
    )
  }
  const d = q.data
  const lines = changeLines(d.blocks)
  const live = pageAddress(liveUrl, d.live_path)
  const staging = pageAddress(stagingUrl, d.staging_path)
  return (
    <div className="rounded-md border bg-background text-foreground px-3 py-2 space-y-2" data-testid="block-changes">
      {lines.length === 0 ? (
        <p className="text-xs text-muted-foreground" data-testid="block-changes-none">
          No block was added, removed, changed or moved: what changed is the page&apos;s other settings,
          such as its title, address, search details, or whether it shows the header and footer.
        </p>
      ) : (
        <ul className="space-y-0.5 text-xs">
          {lines.map((l, i) => (
            <li key={l.kind + ':' + l.id + ':' + i} className="flex items-start gap-1.5" data-testid="block-change">
              <span className={cn('mt-1 w-1.5 h-1.5 rounded-full shrink-0', DOT[l.kind])} />
              <span>{l.text}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {live ? (
          <a href={live} target="_blank" rel="noopener" data-testid="block-changes-live"
            className="min-h-[48px] px-3 inline-flex items-center gap-1.5 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation">
            View live <ExternalLink className="w-3.5 h-3.5" />
          </a>
        ) : (
          <span className="min-h-[48px] px-1 inline-flex items-center text-xs text-muted-foreground">Not on the live site yet</span>
        )}
        {staging ? (
          <a href={staging} target="_blank" rel="noopener" data-testid="block-changes-staging"
            onClick={e => openStaging?.(e, d.staging_path)}
            className="min-h-[48px] px-3 inline-flex items-center gap-1.5 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation">
            View staging {stagingProtected ? <Lock className="w-3 h-3" /> : <ExternalLink className="w-3.5 h-3.5" />}
          </a>
        ) : (
          <span className="min-h-[48px] px-1 inline-flex items-center text-xs text-muted-foreground">
            {stagingUrl ? 'Deleted on staging' : 'Staging needs a site address'}
          </span>
        )}
      </div>
    </div>
  )
}
