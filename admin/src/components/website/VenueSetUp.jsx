// A venue that has no page on the website yet: makes its record, after which
// its parts and its page can be filled in. Nothing goes live by itself.

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { refusalText } from '@/components/website-builder/pages/formParts'
import { Btn, EmptyPage, ErrorNote } from '@/components/kit'

export function VenueSetUp({ venue, onMade }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('website')
  const make = useMutation({
    mutationFn: () => api.post('/website/config', { venue_id: venue.id }),
    onSuccess: row => {
      if (row?.id) qc.setQueryData(['website-config', venue.id], row)
      qc.invalidateQueries({ queryKey: ['website-config', venue.id] })
      qc.invalidateQueries({ queryKey: ['website-configs'] })
      onMade?.()
    },
  })
  return (
    <EmptyPage title={venue.name + ' isn\'t on the website yet'} testid="venue-set-up"
      text={canManage
        ? 'Give it a page, then fill in its hours, its address and how to reach it. Guests see it once you publish.'
        : 'Someone who can change the website can add it.'}>
      {canManage && <Btn kind="main" busy={make.isPending} onClick={() => make.mutate()} data-testid="venue-set-up-make">Add {venue.name}</Btn>}
      <ErrorNote error={make.error && { message: 'Not added: ' + refusalText(make.error) }} />
    </EmptyPage>
  )
}
