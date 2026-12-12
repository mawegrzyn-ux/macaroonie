// Emails: a booking email's design for the venue and one for the group, the
// look and the venue's email settings (the email designer's PR 1). The
// designs and the look hold no ids, so the sweep's replay as the other
// tenant makes that tenant's own rows (the venue's design is refused: the
// venue isn't theirs).
// After online ordering, where the email settings have always been made.
import { makeDesign, richText, newBlock } from '../../../../shared/emailDesign.js'

export const order = 130

export const kinds = { designId: ['email_templates'] }

export async function fill(ctx) {
  const { V, mark, step, put, post } = ctx
  const design = (prefix, words) => makeDesign(prefix, [
    { type: 'heading', data: newBlock('heading', { text: mark + ' ' + words + ', {guest_name}' }).data },
    { type: 'text', data: newBlock('text', { doc: richText('Your table at {venue_name} is booked.') }).data },
    { type: 'details', data: newBlock('details').data },
    { type: 'button', data: newBlock('button', { label: 'Manage your booking', link: '{manage_link}' }).data },
  ])
  await step('email design', () => put('/api/email-templates/designs', {
    venue_id: V, kind: 'booking.confirmation', subject: mark + ' Thanks from {venue_name}', preheader: '', design: design('fx', 'see you'),
  }))
  await step('group email design', () => put('/api/email-templates/designs', {
    venue_id: null, kind: 'booking.reminder', subject: mark + ' See you soon', preheader: 'On {booking_date}', design: design('fy', 'soon'),
  }))
  await step('email look', () => put('/api/email-templates/look', {
    look: {
      v: 1,
      header: [newBlock('logo', {}, 'lh1')],
      footer: [newBlock('footer', { doc: richText(mark + ' {venue_name}') }, 'lf1')],
    },
  }))
  await step('email settings', () => post(`/api/email-templates/settings/${V}`, { email_provider: 'smtp', from_name: mark + ' Thai' }))
}
