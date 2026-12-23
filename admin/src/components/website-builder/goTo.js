// components/website-builder/goTo.js
//
// Go to block (website builder step S2): where the Publish window's check
// sends the person. website/builder.jsx reads ?section=&venue=&page=&block= once,
// opens the section, and passes { page, block } down in this context: the
// Pages list opens the page (page), then the page builder selects the block,
// opens its settings and scrolls to it (block). Each part clears what it used.
import { createContext, useContext } from 'react'

export const GoToContext = createContext({ target: null, clear: () => {} })
export const useGoTo = () => useContext(GoToContext)
