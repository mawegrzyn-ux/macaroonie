// src/pages/help/how-we-work.jsx
// The Help page's "How we work" section (docs/PROCESS_FLOWS.md step 1: stations
// and the steps of each recipe). Help.jsx gathers every file in this folder
// (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'how-we-work'
export const label = 'How we work'
export const order = 375.2

export function Section() {
  return (
    <section id="how-we-work" data-help="">
      <H2>How we work</H2>
      <P>
        <strong>How we work</strong> (main menu, under Stock, after Recipes) says how each thing in your restaurants is
        done, step by step: what happens, at which station, how long it takes and what goes in. A recipe says what a
        dish is made of and what it costs. This page says how it is made. It is the same for every venue.
      </P>
      <P>
        Everyone who can see Recipes can read it. Changing it needs <strong>Manage</strong> on Recipes. You can write and
        change everything on the page yourself, or ask Pepper to do it.
      </P>
      <H3>Name your stations</H3>
      <P>
        Start on the <strong>Stations</strong> tab. A station is a place where something is done or kept: Fry, Fridge,
        Build, Pass. Tap <strong>Start with the usual ones</strong> and change their names, or use the names your
        kitchen screens have already. Say what each one is for, give it a colour, and drag them into the order the work
        goes through them. Then tap <strong>Save stations</strong>.
      </P>
      <P>
        A station that steps use can&apos;t be taken off the list: give those steps another station first. Naming
        stations here changes nothing on your kitchen screens. Where tickets go is still set by the kitchen flow.
      </P>
      <H3>Write the steps of a dish</H3>
      <P>
        On the <strong>Steps</strong> tab, open a recipe and tap <strong>Write the first step</strong>. For each step,
        say:
      </P>
      <DataTable
        head={['Box', 'What to put in it']}
        rows={[
          ['What happens', 'A short instruction: Fry the fillet until golden.'],
          ['Station', 'Where it happens.'],
          ['Kind of work', 'Cook, cut, put together, clean and so on.'],
          ["Somebody's hands", 'How long a person is busy with it. 4 is four minutes, 0:10 is ten seconds.'],
          ['Waiting, nobody needed', 'How long it cooks, rests or sets by itself. 24 h and 2 days work too.'],
          ['What goes in', "Tick which of the recipe's ingredients this step uses."],
        ]}
      />
      <P>
        Nothing is kept until you tap <strong>Save changes</strong>. <strong>Undo</strong> and <strong>Redo</strong> are
        at the top, and leaving with something not saved asks first.
      </P>
      <InfoBox type="tip">
        Leave a time empty when nobody knows it. The page then says <strong>at least</strong> in front of the total, and
        names the steps to ask about. A guess looks just like a real time to whoever reads it later.
      </InfoBox>
      <H3>Parts that are made side by side</H3>
      <P>
        Most dishes have parts: the fish, the bun, then putting it together. Tap <strong>Add a part</strong> and name it.
        Tick <strong>At the same time as</strong> when a part is made beside the one above it, to be ready with it. The{' '}
        <strong>Clock</strong> shows the parts on a time line, and when the shorter one has to start. Where a station has
        two things to do at once, it says so.
      </P>
      <P>
        Drag a step or a part by the grip on its left, also from one part into another. <strong>Up</strong> and{' '}
        <strong>Down</strong> in the step&apos;s own box do the same without dragging.
      </P>
      <H3>What is still missing, and Checked</H3>
      <P>
        Beside the steps you see what is still missing: a step with no station, an ingredient no step uses, something a
        step takes that the recipe no longer has. Tap <strong>Open it</strong> to go to the step. Once every step
        has words and a station, tick <strong>Checked: this is how we do it</strong> and save. Until then
        everyone sees that it is a draft. If something needed goes missing again, it goes back to a draft.
      </P>
      <H3>Variations of a recipe</H3>
      <P>
        A variation with no steps of its own shows the steps of the recipe it varies, and follows them. Tap{' '}
        <strong>Give it steps of its own</strong> to copy them and change the copy.
      </P>
      <H3>A process that is not a dish</H3>
      <P>
        Tap <strong>New process</strong> for anything else you do the same way each time: taking in a delivery, filtering
        the fryers, closing the bar. It works just like a dish, with a name of its own and no ingredients list.
        To have someone tick a list every day, use Checklists: this page says how a thing is done, not whether it was
        done today.
      </P>
      <H3>Let Pepper write or change the steps</H3>
      <P>
        Pepper can do everything this page does. Ask in your own words, on the page or in the chat:
      </P>
      <DataTable
        head={['Ask for', 'For example']}
        rows={[
          ['A first draft', 'Write the steps of the fish burger from its method.'],
          ['A change', 'In the fish burger, step 2 now takes 4:30. Put a check before it goes to the pass.'],
          ['A process of your own', 'Write down how we take in a delivery: check the van, check temperatures, put it away.'],
          ['Stations', 'Add a station called Salad after Fry.'],
          ['A question', 'Which dishes have no steps yet? What happens at the Build station?'],
        ]}
      />
      <P>
        Pepper shows you every step or change on a card first, and nothing happens until you tap the button on it, such
        as <strong>Write them</strong> or <strong>Change it</strong>. <strong>Undo</strong> on the card takes it back for
        ten minutes. What Pepper writes is always a draft for a person to check, and a
        time nobody told it stays empty. If someone else saved the same steps in between, Pepper&apos;s change is refused
        instead of writing over theirs.
      </P>
      <H3>Two people at once, and deleting</H3>
      <P>
        If someone else has saved the same steps since you opened them, your Save is held back and the page tells you,
        so you don&apos;t write over their work without knowing. <strong>Delete these steps</strong> takes the steps away for every venue and leaves the recipe.
        Deleting a recipe deletes its steps with it.
      </P>
    </section>
  )
}
