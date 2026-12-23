// Website > Header: the header every page shares (SharedChrome.jsx).

import { HeaderBlockEditor } from './editors/SiteBlockEditors'
import { SharedChrome } from './SharedChrome'

export function BrandHeaderSection() {
  return (
    <SharedChrome field="header_config" title="Header" currentLabel="Every page" saveLabel="Save the header" Editor={HeaderBlockEditor}
      hint="At the top of every page: your logo, the links and the button to book. A page can have a header of its own, or none, in the Page builder." />
  )
}
