// src/pages/docs/media-library.jsx
// The Docs page's "Media Library" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono } from './parts.jsx'

export const id = 'media-library'
export const label = 'Media Library'
export const order = 440

export function Section() {
  return (
    <section id="media-library" data-doc="">
      <H2>Media Library</H2>
      <P>
        One component, <Mono>MediaLibraryModal</Mono> in{' '}
        <Mono>components/media/MediaLibrary.jsx</Mono>, in two shapes. As a picker (
        <Mono>mode="picker"</Mono>) it is the kit&apos;s wide <Mono>Modal</Mono>, drawn in{' '}
        <Mono>{'<body>'}</Mono>, and returns <Mono>(url, item)</Mono> through <Mono>onPick</Mono>. With{' '}
        <Mono>inline</Mono> it is the Media page (<Mono>pages/Media.jsx</Mono>, <Mono>/media</Mono>): folders, files,
        and the chosen file&apos;s details. A file is a <Mono>media_items</Mono> row, a folder a{' '}
        <Mono>media_categories</Mono> row, and Added for is its <Mono>scope</Mono>. API routes live in{' '}
        <Mono>routes/media.js</Mono> (<Mono>/api/media</Mono>). The page opens for anyone with Website view, and for
        whoever manages Menus, Menu screens, Store tech, Gift vouchers or Guest emails.
      </P>
      <P>
        <Mono>useLibrary.js</Mono> holds what both share: the filters, the files (<Mono>useInfiniteQuery</Mono>, 200 at
        a time with <Mono>offset</Mono>, Show older ones; the search is the server&apos;s), what is chosen, and{' '}
        <Mono>add()</Mono>: one file at a time, <Mono>fileProblem()</Mono> first, then check-duplicate, whose answer the
        person gives in the page (<Mono>media-duplicate</Mono>); Delete the old one deletes only after the new file is
        up. A refused or failed file stays listed until it is closed. <Mono>MediaDetails.jsx</Mono> has the side
        parts: <Mono>FileDetails</Mono> (one Save; <Mono>onDirty</Mono> lets the page hold a move and ask),{' '}
        <Mono>SeveralFiles</Mono> (<Mono>POST /items/bulk</Mono>), the folder window and <Mono>Adding</Mono>. The words
        are <Mono>mediaWords.js</Mono> (<Mono>addedFor()</Mono> names a scope), tested by{' '}
        <Mono>api/test/website-media-words.test.mjs</Mono>.
      </P>
      <P>
        <Mono>ImageEditor.jsx</Mono>: react-easy-crop&apos;s <Mono>croppedAreaPixels</Mono> count from the top left of
        the picture as turned, so the saved part is cut from the turned canvas with nothing added. A turned picture is
        drawn small enough (<Mono>fit</Mono>) that the frame can hold all of it. Change this picture posts to{' '}
        <Mono>/items/:id/replace</Mono>, which gives the file a new address and leaves the old file where it is: whatever stored the
        old address (pages, menus, screens, the logo) goes on showing the old picture; whatever stored the id (the Gallery block,
        voucher cards, H&amp;S actions) follows.
      </P>
      <P>
        Uploads and changes need Website, Menus, Menu screens, Till setup, Gift vouchers or Guest emails manage
        (<Mono>PERM.manage</Mono> in <Mono>routes/media.js</Mono>; <Mono>canEdit</Mono> in{' '}
        <Mono>useLibrary.js</Mono> is the same list; Recipes manage alone uploads for the recipes scope). Pictures up to 12 MB; MP4 / WebM videos up
        to 150 MB (migration 167, for menu screens): <Mono>req.parts()</Mono> gets a 150 MB limit
        per call and each part is checked against its own type&apos;s limit, and sharp only reads
        pictures. <Mono>GET /items?kind=image|video</Mono> filters; the picker takes a{' '}
        <Mono>kind</Mono> prop (picker default image, manager all). nginx caps request bodies at
        30 MB, so every deploy runs <Mono>scripts/ensure-nginx-media-upload.sh</Mono>: a regex
        location for the two upload routes (160 MB, request buffering off, 300 s timeouts) before
        each <Mono>location /api/</Mono> block, with that block&apos;s proxy_pass and limit_req;
        idempotent, <Mono>nginx -t</Mono> or restore. <Mono>POST /items/check-duplicate</Mono>{' '}
        returns <Mono>hash</Mono> too.
      </P>
      <P>
        <Mono>.ico</Mono> pictures (favicons) are taken by <Mono>/api/media/items/upload</Mono>,{' '}
        <Mono>/items/:id/replace</Mono> and <Mono>/website/upload</Mono> (kind images):{' '}
        <Mono>utils/icon.js</Mono> takes a file as an icon when the browser calls it{' '}
        <Mono>image/x-icon</Mono> or <Mono>image/vnd.microsoft.icon</Mono>, or gives no useful type
        (<Mono>application/octet-stream</Mono>) and the name ends <Mono>.ico</Mono>
        (<Mono>mayBeIcon()</Mono>); the first bytes must then be an ICO header
        (<Mono>isIcon()</Mono>, else 422) and it is stored as <Mono>image/x-icon</Mono> /{' '}
        <Mono>.ico</Mono>. Media reads its size from the header (<Mono>iconSize()</Mono>, sharp
        can&apos;t read ICO). <Mono>readUpload()</Mono> / <Mono>pictureSize()</Mono> in{' '}
        <Mono>media.js</Mono> serve both of its upload routes. In the admin, the Media
        library&apos;s file filter and <Mono>isImageFile()</Mono> (dropped files) take a typeless
        file named <Mono>.ico</Mono>; the Favicon field&apos;s file picker accepts{' '}
        <Mono>image/*,.ico</Mono>.
      </P>
      <H3>Files dropped onto the editors</H3>
      <P>
        <Mono>lib/fileDrop.js</Mono>: <Mono>useFileDrop()</Mono> (handlers that react only to file
        drags; the innermost area takes the drop), <Mono>uploadMedia()</Mono> (sha-256 in the
        browser, reuses the item with the same hash in that scope through check-duplicate, else
        uploads), <Mono>mediaSize()</Mono> (a picture&apos;s or video&apos;s size, a video&apos;s
        length), <Mono>noImageDrag</Mono> and <Mono>installDropGuard()</Mono> (main.jsx: a drop
        nothing takes is cancelled with dropEffect none, so the browser never opens the file over
        the admin; inputs and contenteditable keep their own drops).{' '}
        <Mono>components/FileDropArea.jsx</Mono> wraps a picture field. Where it is used: the board
        designer canvas (onto an image / video block replaces its url, else a new block at the drop
        point the file&apos;s shape; videos get <Mono>opts.duration</Mono>), the menu designer pages
        (onto an image block, else a new image block at the grid cell), the page builder canvas
        (onto image / hero / story_with_stamp, <Mono>PICTURE_FIELD</Mono> in PageBuilder.jsx, else
        a new Image block after the block dropped on; uploads through <Mono>/website/upload</Mono>),
        the website&apos;s <Mono>ImageField</Mono> (<Mono>pages/formParts.jsx</Mono>), the designers&apos; picture panels and the Menus
        page dish / section pictures. In both designers the canvas cancels <Mono>dragstart</Mono>{' '}
        and the blocks are <Mono>user-select: none</Mono> / <Mono>-webkit-touch-callout: none</Mono>:
        the browser&apos;s own picture drag used to start on a mouse press on a picture, cancel the
        pointer move (pointercancel) and leave the block where it was.
      </P>
      <H3>Pepper writes a picture&apos;s alt text</H3>
      <P>
        <Mono>POST /api/ai/media/items/:id/alt-text</Mono> (<Mono>routes/mediaAltAi.js</Mono>, registered by
        the website area at <Mono>/api/ai/media</Mono> for the 5 minute proxy timeout). Guards: media
        manage (Website, Menus, Menu screens, Till setup, Gift vouchers or Guest emails, as the library&apos;s uploads) and
        AI assistant view; 30 a minute. The id is checked as a UUID and read inside{' '}
        <Mono>withTenant()</Mono> with the site&apos;s <Mono>tenant_site.language</Mono>: another
        group&apos;s picture is 404, a video 422; then <Mono>pepperOn()</Mono> (403 when Pepper is off).{' '}
        <Mono>mediaBytes()</Mono> (printDesignSvc.js) reads the file from <Mono>/uploads</Mono> or the
        storage&apos;s address. Answers <Mono>{'{ alt_text, language }'}</Mono> and saves nothing: the
        page puts the words in its What it shows box and the person saves them with{' '}
        <Mono>PATCH /api/media/items/:id</Mono>.
      </P>
      <P>
        <Mono>services/mediaAltAi.js</Mono>: <Mono>pictureForModel(bytes, mimetype)</Mono> makes a JPEG at
        most 1024 px on its long side with sharp (rotated, see-through parts white, an SVG drawn at 144
        dpi), or without sharp sends a JPEG, PNG, GIF or WebP up to 5 MB as it is; null when it can&apos;t
        be read (422). <Mono>altTextFor()</Mono> makes one <Mono>askForJson()</Mono> call (fast model, low
        effort, use <Mono>alt_text</Mono>, counted in <Mono>ai_requests</Mono>) with the picture, the
        language&apos;s name from <Mono>SITE_LANGUAGES</Mono> (en-GB when none is set) and the file name
        as data; no ids go to the model. <Mono>toAltText()</Mono> cuts it to 300 (<Mono>ALT_MAX</Mono>),
        takes off quotes and an opening like Image of, and starts it with a capital; empty is 422.
      </P>
      <P>
        Admin: <Mono>FileDetails</Mono> in <Mono>MediaDetails.jsx</Mono> offers the button
        (<Mono>media-alt-write</Mono>) to people who can change media when <Mono>/ai/status</Mono> says{' '}
        <Mono>can_chat</Mono>, for pictures. The part is drawn anew for each file, so an answer never
        fills another picture&apos;s box, and the box is read only while the call runs; a note (<Mono>media-alt-written</Mono>) says to check it and save, and an error shows in{' '}
        <Mono>media-alt-error</Mono>. Tests: <Mono>api/test/media-alt-text.test.mjs</Mono>.
      </P>
    </section>
  )
}
