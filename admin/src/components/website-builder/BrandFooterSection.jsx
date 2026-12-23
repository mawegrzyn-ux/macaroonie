// Website > Footer: the footer every page shares (SharedChrome.jsx).

import { FooterBlockEditor } from './editors/SiteBlockEditors'
import { SharedChrome } from './SharedChrome'

export function BrandFooterSection() {
  return (
    <SharedChrome field="footer_config" title="Footer" currentLabel="Every page" saveLabel="Save the footer" Editor={FooterBlockEditor}
      hint="At the foot of every page: your links, social pages and the small print. A page can have a footer of its own, or none, in the Page builder." />
  )
}
