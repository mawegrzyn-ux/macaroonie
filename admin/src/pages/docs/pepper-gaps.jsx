// src/pages/docs/pepper-gaps.jsx
// The Docs page's "What Pepper can't do yet" section (the pepper area, 31 Dec
// 2026): every area's pages set against Pepper's tools. Docs.jsx gathers every
// file in this folder into the page as it loads, so this file stays small: the
// lists (shared/pepperGaps, one file per area) and the part that draws them
// (components/ai/PepperGaps.jsx) are fetched when the section is on the page.
import { lazy, Suspense } from 'react'
import { H2, P, Mono } from './parts.jsx'

export const id = 'pepper-gaps'
export const label = 'What Pepper can\'t do yet'
export const order = 340.5

const PepperGaps = lazy(() => import('@/components/ai/PepperGaps.jsx'))

export function Section() {
  return (
    <section id="pepper-gaps" data-doc="">
      <H2>What Pepper can&apos;t do yet</H2>
      <P>
        Every page of the office, the phone app and what guests do, set against Pepper&apos;s tools: what a person can do
        there, and whether Pepper does it, does part of it, opens the form, only links to the page, or can&apos;t. It was read
        against the code on 31 Dec 2026 and is a list to plan from: nothing here builds a tool. The lists are data, one
        file per area in <Mono>shared/pepperGaps/</Mono>; a pull request that changes a tool, a route or a page changes
        its line there too. <Mono>api/test/pepper-gaps-cover.test.mjs</Mono> fails when a page, a tool, a form or a route
        that changes something has no place in the list, or the list names one that is gone.
      </P>
      <Suspense fallback={<P>Loading the list...</P>}>
        <PepperGaps />
      </Suspense>
    </section>
  )
}
