// Emails: the booking emails' template and settings (bookings' late steps
// until the emails area was made, 12 Dec 2026).
// After online ordering, where the email settings have always been made.
export const order = 130

export async function fill(ctx) {
  const { V, mark, step, post } = ctx
  await step('email template', () => post('/api/email-templates', { venue_id: V, type: 'confirmation', subject: mark + ' Thanks', body_html: '<p>' + mark + ' see you</p>' }))
  await step('email settings', () => post(`/api/email-templates/settings/${V}`, { email_provider: 'smtp', from_name: mark + ' Thai' }))
}
