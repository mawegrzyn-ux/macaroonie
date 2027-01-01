// src/pages/docs/how-we-work.jsx
// The Docs page's "How we work" section (docs/PROCESS_FLOWS.md step 1). Docs.jsx
// gathers every file in this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox } from './parts.jsx'

export const id = 'how-we-work'
export const label = 'How we work'
export const order = 256

export function Section() {
  return (
    <section id="how-we-work" data-doc="">
      <H2>How we work</H2>
      <P>
        Step 1 of <Mono>docs/PROCESS_FLOWS.md</Mono> (migration 444, 1 Jan 2027): the group&apos;s stations, and the
        steps of each recipe or of a process of the group&apos;s own, on the page <Mono>/how-we-work</Mono> and by
        Pepper. Area <Mono>work</Mono>, notes in <Mono>docs/claude/areas/work.md</Mono>. It lies beside the kitchen flow
        and sends no ticket anywhere.
      </P>
      <H3>Tables</H3>
      <P>
        <Mono>work_stations</Mono>: <Mono>name</Mono> (one of each in a group, whatever its case), <Mono>type</Mono>{' '}
        door | store | work | hold | pass | service, <Mono>colour</Mono>, <Mono>sort_order</Mono>.{' '}
        <Mono>work_processes</Mono>: <Mono>recipe_id</Mono> (cascade, one a recipe) or a <Mono>name</Mono> of its own,
        never both; <Mono>doc</Mono> jsonb; <Mono>status</Mono> draft | live (live: a person has checked it);{' '}
        <Mono>version</Mono>, a new uuid with each save. Both force RLS and are <Mono>shared</Mono> for someone limited to
        certain venues. Neither has a venue.
      </P>
      <H3>The document</H3>
      <P>
        <Mono>{'{ parts: [{ id, name, together, steps: [{ id, kind, station_id, words, hands_secs, wait_secs, takes }] }] }'}</Mono>.
        Parts follow one another; one with <Mono>together</Mono> is made beside the part above it, to be ready with it.
        Both times are <Mono>null</Mono> while nobody knows them: they count as nothing in a sum that then says
        &quot;at least&quot;. <Mono>takes</Mono> names <Mono>{'i:<item id>'}</Mono> or <Mono>{'r:<prep recipe id>'}</Mono>,
        never an amount (the recipe&apos;s) and never a recipe line (a save of the recipe makes those anew). Any other
        field is refused. At most 12 parts, 60 steps, a time of seven days.
      </P>
      <P>
        The rules are in <Mono>shared/work/steps.js</Mono>, one for the API, the page and Pepper:{' '}
        <Mono>docProblems()</Mono> (what is missing; one that <Mono>stops</Mono> keeps it a draft),{' '}
        <Mono>timesOf()</Mono>, <Mono>clockOf()</Mono>, <Mono>moveStep()</Mono>, <Mono>parseStepTime()</Mono>.
      </P>
      <H3>Routes</H3>
      <P>
        <Mono>/api/work</Mono> (<Mono>api/src/routes/work.js</Mono>). Reading needs Recipes View, changing Recipes Manage.
      </P>
      <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1 mb-3">
        <li><Mono>GET /stations</Mono>: the stations in order with how many processes use each, the list&apos;s <Mono>version</Mono>, and the kitchen screens&apos; own names to start from.</li>
        <li><Mono>PUT /stations</Mono> <Mono>{'{ stations, version }'}</Mono>: the whole list. 409 <Mono>stale</Mono>; 409 <Mono>in_use</Mono> names what uses a station left out.</li>
        <li><Mono>GET /</Mono>: every recipe and own process with its times, stations, state and how much is missing.</li>
        <li><Mono>GET | PUT | DELETE /recipes/:recipeId</Mono>: one recipe&apos;s steps. A PUT sends the whole document, <Mono>status</Mono> and the <Mono>version</Mono> it was made from (null for the first). 409 <Mono>stale</Mono>; 422 <Mono>not_ready</Mono> when it can&apos;t be live.</li>
        <li><Mono>POST /own</Mono>, <Mono>GET | PUT | DELETE /own/:workId</Mono>: a process with no recipe. 409 <Mono>name_taken</Mono>.</li>
      </ul>
      <P>
        Everything is read and written through <Mono>api/src/services/workSvc.js</Mono>, one change to a group at a time
        (an advisory lock). A variation without steps answers its head recipe&apos;s in <Mono>head_doc</Mono>. An item
        merged into another is read as what it became.
      </P>
      <H3>Pepper</H3>
      <P>
        <Mono>api/src/ai/tools/work.js</Mono>: <Mono>find_processes</Mono> and <Mono>process_steps</Mono> read;{' '}
        <Mono>write_process</Mono> (all the steps, always a draft), <Mono>change_process</Mono> (by step number) and{' '}
        <Mono>change_stations</Mono> are confirmed and can be undone; <Mono>delete_process</Mono> is destructive. All go
        through the routes above. The model sees names and step numbers, never ids, and a card pins the version it was
        worked out from.
      </P>
      <InfoBox type="info">
        Not here yet: publishing, a venue&apos;s differences, checks and limits, charts for many products, the phone,
        print and the kitchen screen. The order they come in is section 12 of the plan.
      </InfoBox>
    </section>
  )
}
