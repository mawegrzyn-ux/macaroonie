// components/website-builder/blockLabel.js
//
// A block's name as the builder shows it (step E3): its own name when it has
// one, with the type's label under it, else the type's label ("Rich text",
// never "rich_text"). Read by the outline (Outline.jsx), the page builder
// (PageBuilder.jsx) and the Publish window's Show changes (BlockChanges.jsx,
// website S3 part 3), so a block is called the same thing everywhere.

import { BLOCK_BY_KEY } from './blockRegistry'

/** { name, type }: type is the block type's label when the block has a name of its own, else null. */
export function blockLabel(b) {
  const type = BLOCK_BY_KEY[b?.type]?.label || b?.type || 'Block'
  const name = String(b?.name || '').trim()
  return { name: name || type, type: name ? type : null }
}
