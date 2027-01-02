// src/pages/help/how-we-work.jsx
// The Help page's "How we work" section (docs/PROCESS_FLOWS.md step 1: stations
// and the steps of each recipe; step 2: on the phone, on paper, with pictures). Help.jsx gathers every file in this folder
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
          ['Picture', 'How it should look, or how to do it. Pick one from your Media, or drop one on the box.'],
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
      <H3>A page for each station</H3>
      <P>
        Staff learn a station before they learn a dish. On the <strong>Stations</strong> tab, tap{' '}
        <strong>Its page</strong> beside a station and write what it is for, add a picture of it ready for work, list the
        tools with what each is for, and say what is <strong>always</strong> and <strong>never</strong> done there. Beside
        it you see every dish and job with a step at that station. Tap <strong>Save changes</strong> when you are done.
        Taking a station off the list takes its page with it.
      </P>
      <H3>On the phone: follow the steps</H3>
      <P>
        In the phone app, tap <strong>How we work</strong>. Everyone who can see Recipes has it. Pick your station to see
        what it needs and what is done there, or find a dish or a job. <strong>Follow the steps</strong> shows one step at
        a time: its picture, what to do, where, what goes in and how much, and how long it takes. The screen stays on
        while you follow, where the phone allows it. The phone needs the internet for this.
      </P>
      <P>
        The amounts are the recipe&apos;s, for as many portions as the recipe makes: the page says how many. When two steps
        use the same ingredient, the amount is left out, because the recipe doesn&apos;t say how much goes in at which.
      </P>
      <H3>Time a step, and take its photo</H3>
      <P>
        With <strong>Manage</strong> on Recipes, each step on the phone also has <strong>Time it</strong>. Tap it when
        somebody starts, go on to other steps or dishes if you like, and tap <strong>Stop</strong> at the top when they are done.
        Then say what it was:{' '}
        <strong>Somebody&apos;s hands</strong> or <strong>Waiting</strong>. The time is saved on that step for every venue.
        This is the quickest way to fill in the times nobody knows. <strong>Take a photo</strong> puts the picture you
        take on that step at once.
      </P>
      <H3>On paper</H3>
      <P>
        Tap the printer at the top of a dish, a job or a station&apos;s page. It prints on A4, for a folder or the wall;
        pick a larger paper in the print window for a bigger one. Save your changes first: paper shows what is saved. A
        draft says on the paper that it is one, and each sheet has the day it was printed.
      </P>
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
      <H3>Let Pepper draft many recipes in one go</H3>
      <P>
        When recipes have no steps yet, the page says how many, with <strong>Draft them</strong>. You need Manage on Recipes,
        Pepper, and your stations named. Recipes with a typed method are ticked for you. One with only ingredients can be
        ticked too, but then Pepper can only guess. Tap <strong>Draft</strong> and the drafts come in, a few at a time.
      </P>
      <P>
        Tap <strong>Look at the steps</strong> on each. Beside a time you see the words of the method it was read from; a
        time the method doesn&apos;t say stays empty. If Pepper used a time, a temperature or a count that isn&apos;t in the
        method, the draft says so and isn&apos;t ticked: look before you keep it. Still read every draft: a figure can be
        right and stand in the wrong step. Then tap <strong>Save</strong>. What
        you keep is a draft until someone opens it and ticks <strong>Checked</strong>. What you don&apos;t keep is gone
        when you leave the page. If you stop, or Pepper can&apos;t go on, what is left stays on the list and you can
        carry on.
      </P>
      <InfoBox type="tip">
        The better the typed method on the recipe, the better the draft. A method that says &quot;fry for 5 minutes&quot; gives
        a step with its time; &quot;fry&quot; gives a step without one.
      </InfoBox>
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
          ['A picture', 'Send a photo in the chat and say: put this on step 3 of the fish burger.'],
          ['Stations', 'Add a station called Salad after Fry.'],
          ["A station's page", 'At Fry, the blue tongs are for fish only. Never leave the fryer alone.'],
          ['A question', 'Which dishes have no steps yet? What do I need at the Build station?'],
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
