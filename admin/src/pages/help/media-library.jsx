// src/pages/help/media-library.jsx
// The Help page's "Media" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'media-library'
export const label = 'Media'
export const order = 480

// ── MEDIA ───────────────────────────────────────
export function Section() {
  return (
    <section id="media-library" data-help="">
      <H2>Media</H2>
      <P>
        <strong>Media</strong> (under Brand &amp; web in the menu) is your group&apos;s one store of pictures and
        videos. Every picture anyone uploads, for the website, a menu, a kiosk or a signage screen, is kept here and can
        be used again anywhere.
      </P>

      <H3>Putting a picture somewhere</H3>
      <P>
        Wherever a picture goes there are two buttons: <strong>Upload a picture</strong>, from your computer, and{' '}
        <strong>Choose one of yours</strong>, which opens your pictures in a window. Tap one, then{' '}
        <strong>Use this picture</strong>. You can also drop a picture from your computer straight onto the place.
        Once a picture is there, <strong>Change</strong> opens the window again and <strong>Take off</strong> takes
        the picture off (it stays in Media). In the window, <strong>Upload a picture</strong> adds one and picks it
        for you.
      </P>

      <H3>Adding pictures and videos</H3>
      <ul className="list-disc ml-5 space-y-1 text-sm text-muted-foreground mb-4">
        <li>On Media, press <strong>Upload</strong>, or drop files anywhere on the page. Several at once is fine.</li>
        <li>They go in the folder that is open. With no folder open, they go in none.</li>
        <li>A picture is a JPG, PNG, WebP, GIF, SVG or ICO file, 12 MB at most. A video is an MP4 or WebM file, 150 MB at most, for signage screens and kiosks. A file that can&apos;t be added says why, and stays on the page until you close it.</li>
        <li>An iPhone photo file (HEIC) can&apos;t be shown on websites: save it as a JPG first.</li>
        <li>When you add a file you have already, it says so and offers <strong>Use the one there</strong>. When another file has the same name, you choose: <strong>Keep both</strong>, <strong>Don&apos;t add it</strong> or <strong>Delete the old one</strong>.</li>
      </ul>

      <H3>Folders, and finding one again</H3>
      <P>
        Folders are down the left. <strong>New folder</strong> makes one; open a folder to rename it (the pencil) or
        delete it (the bin). Deleting a folder keeps its files: they are then in no folder. A gallery on the website
        can show a folder, so a folder deleted leaves that gallery empty.
      </P>
      <P>
        <strong>Find by name</strong> looks through all of them. <strong>Added for</strong> shows the ones uploaded
        for one place, such as Dishes, Kiosks or the website&apos;s big picture. It is only there to find a file again:
        any file can be used anywhere. <strong>Pictures</strong> and <strong>List</strong> are two ways to see them.
      </P>

      <H3>One picture</H3>
      <P>
        Tap a picture to see it with its name, what it shows, its folder and what it was added for. Change any of
        them and press <strong>Save</strong>. Going to another picture first asks if something isn&apos;t saved.
      </P>
      <P>
        <strong>What it shows (alt text)</strong> is a short line such as <em>Pad Thai with prawns and lime</em>. It is
        read out to people who can&apos;t see the picture, search engines read it, and your website&apos;s
        Gallery and Picture blocks and the logo in a Welcome banner use it.
      </P>
      <P>
        Or press <strong>Write it with Pepper</strong>. Pepper looks at the picture and puts the words in the box, in
        your website&apos;s language. Nothing is saved yet: read it, change anything Pepper got wrong (it can&apos;t
        know a dish&apos;s name), then press <strong>Save</strong>. When the box already holds words the button reads{' '}
        <strong>Write it with Pepper instead</strong>, and Pepper&apos;s words take their place. The button shows to
        people who can change Media and use Pepper, when Pepper is switched on for your group. It works on pictures,
        not videos.
      </P>

      <H3>Several at once</H3>
      <P>
        Press <strong>Choose several</strong> and tap the ones you want (or hold Ctrl and click). Then put them in a
        folder, change what they were added for, or delete them, together. <strong>Done choosing</strong> ends it.
      </P>

      <H3>Cropping and turning</H3>
      <P>
        <strong>Crop or turn</strong> opens a picture on its own. Pick a shape (as it is, square, 4 to 3, 3 to 2, wide
        or tall), drag the picture so the part you want is in the frame, and slide <strong>Closer</strong> to go in.{' '}
        <strong>Turn</strong> it left or right, or <strong>Flip</strong> it. The line under it says how big it comes out.
      </P>
      <ul className="list-disc ml-5 space-y-1 text-sm text-muted-foreground mb-4">
        <li><strong>Save as a new picture</strong> adds it beside the old one, which stays as it was.</li>
        <li><strong>Change this picture</strong> puts it in the old one&apos;s place in Media, and asks first: pages, menus and screens that show the old one go on showing it until you pick the picture there again. Only the website&apos;s galleries and the pictures on gift voucher cards follow by themselves. Pick your logo again straight away: until then a printed gift voucher comes out without it.</li>
      </ul>

      <H3>Deleting</H3>
      <P>
        <strong>Delete</strong> asks first. A picture that is deleted goes from every page, menu, kiosk and screen that
        shows it, your live website too, and it can&apos;t be undone. Media doesn&apos;t list where a picture is used,
        so check the places you remember first.
      </P>
      <InfoBox type="info">
        Everyone in your group can look through the pictures. Adding and changing them needs Manage on Website, Menus,
        Digital signage, Store tech, Gift vouchers or Guest emails. Someone with Manage on Recipes only can add a
        recipe&apos;s photo.
      </InfoBox>
    </section>
  )
}
