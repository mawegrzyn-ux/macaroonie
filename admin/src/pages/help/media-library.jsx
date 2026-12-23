// src/pages/help/media-library.jsx
// The Help page's "Media Library" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'media-library'
export const label = 'Media Library'
export const order = 480

// ── MEDIA LIBRARY ────────────────────────────────
export function Section() {
  return (
    <section id="media-library" data-help="">
      <H2>Media Library</H2>
      <P>
        The <strong>Media</strong> page (in the menu, under Website) is your tenant&apos;s
        shared image library. Every image uploaded anywhere in the platform — hero
        shots, brand logos, gallery photos, OG images — is stored here and can be
        picked again from any image field via the new <strong>Choose from library</strong>
        button.
      </P>

      <H3>Two ways to use it</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Picker</strong> — opens automatically when you click "Choose from library"
          next to any image field on the website builder, brand defaults, etc.
          Pick one image and click <strong>Insert selected</strong> — the field gets the URL.
        </li>
        <li>
          <strong>Manager</strong> — open <strong>Media</strong> from the menu to browse,
          rename, recategorise, or bulk-delete without being mid-task. It opens as a normal
          page; use the menu to leave it.
        </li>
      </ol>

      <H3>Categories</H3>
      <P>
        User-defined flat tags. Create them from the panel on the left (&ldquo;+ New category&rdquo;).
        Hover a category to rename or delete. Deleting a category does NOT delete its
        items — they just become uncategorised.
      </P>

      <H3>Scope (form filter)</H3>
      <P>
        Each image is tagged with a <strong>scope</strong> — either &ldquo;shared&rdquo;
        (global library) or a specific form key like <code className="font-mono">website:hero</code>.
        The Form filter dropdown lets you see only images for a particular form, or all.
        Use <strong>Move to scope</strong> in the detail panel to promote an image from
        form-specific to shared (so it can be reused anywhere).
      </P>

      <H3>Upload</H3>
      <ul className="list-disc ml-5 space-y-1 text-sm text-muted-foreground mb-4">
        <li>Click <strong>Upload</strong> in the panel on the left to pick files.</li>
        <li>Or drag image files anywhere onto the modal.</li>
        <li>Multiple files at once is fine; each gets its own progress chip.</li>
        <li>If a file with the same name (or identical contents) exists in the same scope, you&apos;ll be asked: <strong>Replace</strong> / <strong>Keep both</strong> / <strong>Cancel</strong>.</li>
        <li>Set <strong>Upload to</strong> in the panel on the left before uploading to auto-tag new files into a category.</li>
      </ul>

      <H3>Alt text, and Pepper writing it</H3>
      <P>
        Pick a picture and its panel has an <strong>Alt text</strong> box: a short line that says what
        the picture shows, such as <em>Pad Thai with prawns and lime</em>. Screen readers read it out to
        people who can&apos;t see the picture, search engines read it, and your website&apos;s Gallery,
        Image block and hero logo use it. Type it and tap <strong>Save alt text</strong>.
      </P>
      <P>
        Or tap <strong>Write it with Pepper</strong>. Pepper looks at the picture and writes its alt text
        in your website&apos;s language (Website, SEO), and puts it in the box. Nothing is saved yet: read
        it, change anything Pepper got wrong (the name of a dish it can&apos;t know), then tap{' '}
        <strong>Save alt text</strong>. When the box already holds words the button reads{' '}
        <strong>Write it with Pepper instead</strong> (<strong>Write it again with Pepper</strong> after
        Pepper wrote them), and Pepper&apos;s words replace what is in the box. The box can&apos;t be typed
        in while Pepper is looking at the picture.
        The button shows to people who can change media and use Pepper, when Pepper is switched on for your
        group. It works on pictures, not videos.
      </P>
      <InfoBox type="tip">
        Check what Pepper wrote before you save it. Pepper says what it sees; it can&apos;t know your
        dish names or the story behind a picture, and good alt text says what matters to a guest.
      </InfoBox>

      <H3>Multi-select</H3>
      <P>
        Hover a thumbnail to reveal its checkbox; or hold ⌘/Ctrl/Shift while clicking to
        add to selection. The right panel switches to bulk actions: move category, move
        scope, delete all.
      </P>

      <H3>Image editor</H3>
      <P>
        Click <strong>Edit image</strong> in the detail panel to open the editor.
        You can crop (with aspect ratio presets — Free / 1:1 / 4:3 / 3:2 / 16:9 / 9:16),
        rotate in 90° increments, and flip horizontally or vertically.
      </P>
      <P>
        Two ways to save:
      </P>
      <ul className="list-disc ml-5 space-y-1 text-sm text-muted-foreground mb-4">
        <li><strong>Save as new</strong> — creates a fresh image (with a "-edited" suffix on the filename) so the original stays untouched.</li>
        <li><strong>Replace original</strong> — puts the edited picture in the old one&apos;s place in Media. Galleries follow by themselves, and so do the pictures on gift voucher cards. Pages, menus, screens and your logo go on showing the old picture until you pick it there again. Do that for the logo straight away: until then a printed gift voucher comes out without it.</li>
      </ul>
      <InfoBox type="info">
        Brightness, contrast, and other adjustments aren&apos;t in this release —
        just crop / rotate / flip for now. If you need colour adjustments,
        edit the file in your image tool of choice and re-upload.
      </InfoBox>
    </section>
  )
}
