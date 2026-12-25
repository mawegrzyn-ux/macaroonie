// src/pages/help/live-restaurant.jsx
// The Help page's "Live restaurant" section (the scene area,
// docs/RESTAURANT_SCENE.md). Help.jsx gathers every file in this folder
// (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'live-restaurant'
export const label = 'Live restaurant'
export const order = 396

export function Section() {
  return (
    <section id="live-restaurant" data-help="">
      <H2>Live restaurant</H2>
      <P>
        Your venue drawn as pixel art, with its real menu screens and kitchen screens on the walls. It is
        a first version to try: it has no menu link yet, so open it by adding <strong>/live-restaurant</strong> to
        the office&apos;s address. You need View on Store tech, and View on Menu screens to see the menu screens.
      </P>

      <H3>What you see</H3>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Each <strong>menu screen</strong> and <strong>kitchen screen</strong> shows what the real one shows now.</li>
        <li>Each <strong>guest</strong> is a counter order in your kitchen, with its number over their head. The number turns green when the kitchen finishes the order; the guest collects it and leaves. Table orders and online orders have no guest yet.</li>
        <li><strong>Whole floor</strong>, <strong>Counter</strong> and <strong>Kitchen</strong> bring the picture closer.</li>
        <li>Tap a screen, in the picture or in the list below it, to see it large. Tap a guest to see how much of their order is made.</li>
      </ul>

      <H3>Use your own floor</H3>
      <P>
        The page starts with a made-up restaurant. <strong>Open a floor plan</strong> draws yours from a plan
        file. The file stays in the browser you opened it in: it is not sent to Macaroonie, and nobody else sees it.
      </P>
      <InfoBox type="info">Nothing at your venue changes from this page. Taps on a kitchen screen here do nothing.</InfoBox>
    </section>
  )
}
