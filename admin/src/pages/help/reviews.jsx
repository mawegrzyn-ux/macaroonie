// src/pages/help/reviews.jsx
// The Help page's "Reviews" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'reviews'
export const label = 'Reviews'
export const order = 490

// ── Reviews ─────────────────────────────────────
export function Section() {
  return (
    <section id="reviews" data-help="">
      <H2>Reviews</H2>
      <P>
        What guests said, wherever they said it, and which of it your website shows. The line at the top says how
        many wait to be checked, how many are on the website and the stars on average. It shows every venue; untick{' '}
        <strong>Every venue</strong> to see the one in the bar at the top.
      </P>
      <H3>New reviews wait to be checked</H3>
      <P>
        A review that arrives by itself waits under <strong>To check</strong> until someone decides.{' '}
        <strong>Show on the website</strong> puts it on your site&apos;s Reviews block;{' '}
        <strong>Keep it off</strong> keeps it here and never shows it, so the same review doesn&apos;t come back
        as new. You can change your mind later with <strong>Take it off the website</strong> or{' '}
        <strong>Show on the website</strong>.
      </P>
      <P>
        <strong>More</strong> on a review has the rest: your answer to it, the page it was read from (only ever a
        web address), <strong>Put it before the others</strong>, which puts it first in the block, and Delete,
        which asks first. When a whole list is fine, <strong>Put these reviews on the website</strong> above it
        does them all at once: it asks, and says how many someone chose to keep off and how many have 3 stars or
        fewer.
      </P>
      <H3>Add reviews</H3>
      <DataTable
        head={['How', 'What happens']}
        rows={[
          ['Type one in', 'For what a guest told you or wrote in a card: the stars, the words, who and when. It is on the website at once unless you untick that.'],
          ['From Google', 'Fetches the newest reviews of a venue, in a minute or two, while you carry on. The venue needs its Google place first, on the Venues page.'],
          ['From a file', 'A spreadsheet saved as CSV, with the titles reviewer_name, rating, review_text and review_date in its first row. The reviews wait under To check. Add a file once: a second time, its reviews are in the list twice.'],
          ['Deliveroo and Just Eat\'s daily report', 'When another tool sends your delivery app orders (Cash-up settings, Deliveroo and Just Eat), the reviews in it come here by themselves, under To check, each one once. What the guest picked, such as Late delivery, is shown as About. One with stars and no words counts in the average and has nothing to check. Before you put one on the website, check that the app lets you show its reviews.'],
          ['Claude in Chrome', 'Connect Claude to Macaroonie (Pepper page, Connect tab), open your venue\'s reviews on Google, TripAdvisor, Deliveroo or Just Eat, and ask Claude to record the latest ones. Reviews you have already are skipped, so asking again is safe.'],
        ]}
      />
      <InfoBox type="tip">
        Add the Reviews block to a page in the Page builder. It takes the reviews on the website from here by
        itself, the ones you put before the others first.
      </InfoBox>
    </section>
  )
}
