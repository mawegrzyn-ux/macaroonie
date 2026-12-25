// src/pages/docs/live-restaurant.jsx
// The Docs page's "Live restaurant" section (the scene area,
// docs/RESTAURANT_SCENE.md). Docs.jsx gathers every file in this folder
// (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'live-restaurant'
export const label = 'Live restaurant'
export const order = 476

export function Section() {
  return (
    <section id="live-restaurant">
      <H2>Live restaurant</H2>
      <P>
        A prototype (25 Dec 2026): <Mono>/live-restaurant</Mono> draws a venue as isometric pixel art with its real
        menu boards and kitchen screens in it. It only watches. The design is <Mono>docs/RESTAURANT_SCENE.md</Mono>.
        No tables: the floor plan is a file the person opens, kept in <Mono>localStorage</Mono>.
      </P>
      <H3>Routes</H3>
      <DataTable
        head={['Route', 'Access', 'Gives']}
        rows={[
          ['GET /api/scene/venues/:venueId', 'pos_setup view', 'Tills, kiosks and kitchen screens with whether each is on; menu screens (with Screens view); the kitchen\'s orders now and those finished in the last 3 minutes, as numbers and progress. Never a guest\'s name or a dish.'],
          ['GET /api/scene/venues/:venueId/screens/:id', 'screens view', 'What that menu screen shows (screenConfig(), as the screen itself is told), with the order numbers when a board needs them.'],
          ['POST /api/scene/venues/:venueId/kitchen-link', 'pos_setup view', 'A 12-hour link to the kitchen\'s live view that can never bump, with watch=1.'],
        ]}
      />
      <H3>Drawing</H3>
      <P>
        <Mono>shared/scene/</Mono> turns a plan (JSON, millimetres) into a small canvas with a depth for each pixel,
        and has no browser code. <Mono>Stage.jsx</Mono> lays the real screens on it with a CSS matrix, then a second
        canvas with the people and whatever stands in front of a screen.
      </P>
      <H3>Framing</H3>
      <P>
        The kitchen app may be framed by the platform&apos;s own addresses only for previews and for
        {' '}<Mono>?kitchen_live=...&amp;watch=1</Mono> (<Mono>framedPreview()</Mono> in <Mono>posSite.js</Mono>).
        In that mode <Mono>Live.jsx</Mono> shows one screen, ignores taps and never allows bumping, whatever the link says.
      </P>
    </section>
  )
}
