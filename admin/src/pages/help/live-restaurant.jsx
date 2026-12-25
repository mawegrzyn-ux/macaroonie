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
        Your venue in 3D, seen from above, with its real menu screens and kitchen screens on the walls. Find it in
        the menu under <strong>Store tech</strong>. You need View on Store tech, and View on Menu screens to see
        the menu screens.
      </P>

      <H3>What you see</H3>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Each <strong>menu screen</strong> and <strong>kitchen screen</strong> shows what the real one shows now.</li>
        <li>Each <strong>guest</strong> is a counter order in your kitchen, with its number over their head. The number turns green when the kitchen finishes the order; the guest collects it and leaves. Table orders and online orders have no guest yet.</li>
        <li>A <strong>till</strong> or <strong>kiosk</strong> that is on has a lit screen. One that is off is dark, and so is one
          with no device of yours linked. A <strong>two sided kiosk</strong> is two kiosks: its front and its back each take a device.</li>
        <li><strong>Whole floor</strong>, <strong>Counter</strong> and <strong>Kitchen</strong> bring the picture closer.</li>
        <li>Drag the picture sideways to <strong>turn</strong> it, or use the two round arrows. Pinch with two fingers, or tap plus and minus, to come closer or go back.</li>
        <li>Tap a screen, in the picture or in the list below it, to see it large. Tap a guest to see how much of their order is made.</li>
      </ul>

      <H3>Use your own floor</H3>
      <P>
        The page starts with a made-up restaurant. With Manage on Store tech, scroll down to <strong>Floor
        plan</strong> and tap <strong>Open a floor plan</strong> to pick your plan&apos;s file. Only you see it at
        first. Tap <strong>Save this floor plan</strong> and everyone who can open this page sees it, or{' '}
        <strong>Don&apos;t use it</strong> to go back. <strong>Use the Arena
        plan</strong> does the same with a floor plan that comes with Macaroonie. <strong>Open another floor plan</strong> replaces it,
        and <strong>Remove</strong> brings the made-up restaurant back.
      </P>

      <H3>Say where each device is</H3>
      <P>
        Under <strong>Where each device is</strong>, pick the till, kiosk or screen at each place on your plan, then
        tap <strong>Save the places</strong>. A place with none picked shows the next device of its kind, so you only
        need to pick the ones that are wrong.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>A device is in one place. Pick it somewhere else and it leaves the first.</li>
        <li>A device you switch off, or move to another venue, leaves the picture. It has its place again if it comes back, unless you gave the place to another one.</li>
        <li>A new floor plan keeps the devices whose places are on it too. The page says how many lose their place before you save.</li>
        <li>You need View on Menu screens to place the menu screens.</li>
      </ul>
      <P>
        An older tablet may show a simpler picture, with softer shadows or none. If a browser can&apos;t draw 3D at all, the
        page says so, and the list of screens below still works.
      </P>
      <InfoBox type="info">Nothing at your venue changes from this page. Taps on a kitchen screen here do nothing.</InfoBox>
    </section>
  )
}
