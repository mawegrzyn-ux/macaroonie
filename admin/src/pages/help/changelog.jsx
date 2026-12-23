// src/pages/help/changelog.jsx
// The Help page's "What is New" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, P } from './parts.jsx'

export const id = 'changelog'
export const label = "What's new"
export const order = 520

export function Section() {
  return (
    <section id="changelog" data-help="">
      <H2>What&apos;s new</H2>
      <P>
        <strong>What&apos;s new</strong> (Help in the menu) says what has changed in the app, newest first, a
        month at a time. Each entry says what kind of change it is: New, Better, Put right, Works differently,
        Security or Upkeep.
      </P>
      <P>
        Platform admins write the entries there: <strong>New entry</strong>, then <strong>Save the draft</strong>.
        Only platform admins see a draft. <strong>Publish</strong> asks first, then shows it to every restaurant
        group; it publishes what is saved, so save first. <strong>Take it down</strong> hides it again.
      </P>
    </section>
  )
}
