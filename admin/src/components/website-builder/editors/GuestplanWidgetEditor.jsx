// Editor for the Guestplan booking widget embed block.
//
// Guestplan doesn't publish a documented colour/theme API for the embed
// snippet itself (we could not reach docs.guestplan.com to verify one),
// so this can't be wired to the site theme automatically the way our
// own reservations_widget block is. The custom CSS field is a manual,
// best-effort escape hatch for operators willing to inspect the live
// widget's markup themselves — it has no effect if Guestplan renders
// inside a cross-origin iframe.
import { Fold, Line, Words } from './parts'

export function GuestplanWidgetEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  return (
    <div className="space-y-4">
      <Line label="Your Guestplan access key" hint="In your Guestplan account, in the code they give you for your website: the long value beside accessKey."
        value={data.access_key} onChange={set('access_key')} placeholder="Such as 2a5c03b9db21ba87" className="font-mono" />
      <Line label="Heading" hint="Shown where the block sits. Guestplan adds its own booking button, and on a computer it may open its form by itself."
        value={data.heading} onChange={set('heading')} placeholder="None" />
      <Fold id="guestplan-css" title="For a web designer" says="A style of your own for Guestplan's form.">
        <Words label="Your own CSS" rows={4} className="font-mono"
          hint="Guestplan's colours can't be set from your website. CSS here may change them, and does nothing when Guestplan draws its form in a frame."
          value={data.custom_css} onChange={set('custom_css')} placeholder=".gstpln-widget-button { background: #630812 !important; }" />
      </Fold>
    </div>
  )
}
