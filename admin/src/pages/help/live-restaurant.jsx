// src/pages/help/live-restaurant.jsx
// The Help page's "Live restaurant" section (the scene area,
// docs/RESTAURANT_SCENE.md). Help.jsx gathers every file in this folder
// (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'live-restaurant'
export const label = 'Live restaurant'
export const order = 396

export function Section() {
  return (
    <section id="live-restaurant" data-help="">
      <H2>Live restaurant</H2>
      <P>
        Your venue in 3D, seen from above, with its real menu screens and kitchen screens on the walls. Find it in
        the menu under <strong>Store tech</strong>. You need View on Store tech, and View on Menu screens to see
        the menu screens.
      </P>

      <H3>What you see</H3>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Each <strong>menu screen</strong> and <strong>kitchen screen</strong> shows what the real one shows now.</li>
        <li>Each <strong>guest</strong> is a counter order in your kitchen, with its number over their head. The number turns green when the kitchen finishes the order; the guest collects it and leaves. Table orders and online orders have no guest yet. Guests queue at the till or kiosk they ordered at, then wait, and staff do what the kitchen is busy with.</li>
        <li><strong>Cooks</strong> work with what stands in the kitchen: they lift the fryer&apos;s baskets, toss a wok, stir a pan, chop on a board, pack a box and wash up. It shows a working kitchen, not the dish being made. To chop or pack they need a clear part of a worktop, about 80 cm along its front edge; on a full one they wipe it instead.</li>
        <li>A <strong>till</strong> or <strong>kiosk</strong> that is on has a lit screen. One that is off is dark, and so is one
          with no device of yours linked. A <strong>two sided kiosk</strong> is two kiosks: its front and its back each take a device.</li>
        <li><strong>Whole floor</strong>, <strong>Counter</strong> and <strong>Kitchen</strong> bring the picture closer.</li>
        <li>A restaurant with <strong>several levels</strong> has a button for each at the top left of the picture. <strong>All levels</strong> lifts them apart, so you see them at once. Guests and staff take the stairs, the escalator or the lift, and the lift comes when they call it.</li>
        <li>Tap a screen, in the picture or in the list below it, to see it large. Tap a guest to see how much of their order is made.</li>
      </ul>

      <H3>Move the view</H3>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Turn and tilt</strong>: drag the picture, or use the round arrows and the double arrows. You can look from straight above down to almost level.</li>
        <li><strong>Closer</strong>: click the picture, then roll the mouse wheel over what you want to see. On a tablet, pinch. Tap a spot twice to go straight to it.</li>
        <li><strong>Slide along</strong>: hold the right mouse button and drag, or drag with two fingers.</li>
        <li><strong>Up and down</strong>: tap <strong>Up</strong> or <strong>Down</strong> and the camera goes straight up or down, still looking the same way. Hold the button and it keeps going. On a keyboard, hold E or Q.</li>
        <li><strong>All walls</strong> shows every wall at its full height. Without it, the walls in the way are left out and those between rooms are cut low, so you can see in. It works here and in the store designer&apos;s 3D room, and this browser remembers it. You can&apos;t tap what stands behind a wall while it is on.</li>
        <li><strong>Walk inside</strong>: tap the footprints. You come in through the door and look round by dragging. Walk with the stick, or with W, A, S and D; hold Shift to go faster. Walls and equipment stop you, so go through the doors; you can walk through people. Down and Up, or Q and E, take you lower and higher: one tap of Up and you can fly over the counter. The double arrows then look up and down. Tap the footprints again to see it from above. Walk onto stairs or an escalator and you go up or down with them, or tap a level&apos;s button to go straight there.</li>
        <li><strong>Full screen</strong>: the last button. On a tablet one finger then tilts the picture too; on the page it scrolls.</li>
        <li><strong>Put the view back</strong>: the house.</li>
      </ul>

      <H3>Use your own floor</H3>
      <P>
        The page starts with a made-up restaurant. With Manage on Store tech, scroll down to <strong>Floor
        plan</strong> and tap <strong>Draw a floor plan</strong> (below), or <strong>Open one from a file</strong> to pick your plan&apos;s file. Only you see it at
        first. Tap <strong>Save this floor plan</strong> and everyone who can open this page sees it, or{' '}
        <strong>Don&apos;t use it</strong> to go back. <strong>Use the Corner house
        plan</strong> and <strong>Use the Arena plan</strong> do the same with floor plans that come with Macaroonie; both
        have two levels, and the Corner house is made up. The Arena plan has its glass front over both floors and its toilets upstairs since 31 December
        2026: if you use an earlier one, tap <strong>Use the Arena plan</strong> and save it again. Your tills and screens stay linked, but
        changes you made to the floor yourself are replaced. <strong>Open another from a file</strong> replaces it,
        and <strong>Remove</strong> brings the made-up restaurant back.
      </P>

      <H3>Draw or change your floor</H3>
      <P>
        <strong>Draw a floor plan</strong>, or <strong>Change the floor plan</strong> once there is one, opens the store designer.
        At the top you pick how to see it: <strong>Plan</strong> (your floor from above), <strong>3D</strong> (the room as it looks in the live
        restaurant) or <strong>Both</strong>. You can build in each of them. Start from an empty room of your size and shape, or from a ready made plan.
        Above the list on the left you pick what you change: <strong>Things</strong> or <strong>Rooms</strong>.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Add</strong>: tap a thing&apos;s picture on the left. Pick a group, or type in <strong>Find a thing</strong>: other words work too, such as sofa or espresso. <strong>Used here</strong> has what your floor has already. It goes to the nearest free spot: a till on a counter, a screen on a wall, a lamp under the ceiling.</li>
        <li><strong>Tables with their seats</strong>: a table comes with chairs round it and moves with them. Tap it to say how many <strong>Seats</strong> and the <strong>Kind of seat</strong>; a larger table takes more. High tables and window bars take high stools. Type 0 for a table alone.</li>
        <li><strong>Lamps</strong>: under <strong>Decor</strong> (<strong>Lights and plants</strong> on a smaller screen). They hang from the ceiling and follow it when you change its height.</li>
        <li><strong>Colours</strong>: tap a chair, a booth, a table, a lamp, a counter, a plant pot or a sign, and pick a colour for each part. With many parts, <strong>Colour of</strong> says which one. Seats can be leather, quilted leather, linen or velvet, and tops and frames real wood, marble, terrazzo or concrete. Your brand&apos;s come first and change with your brand. <strong>As it comes</strong> takes yours away.</li>
        <li><strong>Your logo and pictures</strong>: under <strong>Signs</strong>. The logo is the one in Brand &amp; theme and changes with it; it can be lit from inside. A picture comes from your Media and takes its shape.</li>
        <li><strong>Move</strong>: tap a thing, then drag it. It sticks to walls and to its neighbours. With a mouse you can drag it straight away.</li>
        <li><strong>Change</strong>: tap a thing for its name, size, height, which way it looks, a copy of it, or to remove it. A till&apos;s stand is low or tall, a kiosk has one side or two, and you say how many menu screens hang in a row.</li>
        <li><strong>Kitchen equipment</strong>: <strong>Cooking</strong> has hobs, woks, fryers, grills, a griddle, ovens (pizza ovens on a stand, with a belt or wood fired), a kebab grill, a rotisserie, a noodle boiler and a teppan table with its seats. <strong>Warm</strong> has what keeps food hot, <strong>Prep</strong> counters, mixers and cutters, <strong>Fridges</strong> also a cold room, shelves, bins and lockers, <strong>Drinks</strong> the coffee machine and the bar, and <strong>Washing</strong> sinks, dishwashers and bins. Tap a hob, a wok cooker or a pizza oven on your floor to change how many burners, woks or decks it has. Every size can be changed to match yours; most chairs, stools and plants only a little, or they would look stretched.</li>
        <li><strong>Cooks</strong>: they go to the hobs, woks, fryers, grills, ovens and prep counters by themselves, as long as you leave the people to it. They also stand behind a teppan table, at a griddle or a grill on a counter, and fetch things from a cold room.</li>
        <li><strong>A cold room</strong>: its door is open, so you can walk in when you walk inside. Put shelves in it as in any room. From above its walls are low and its roof is off, so you see what is in it.</li>
        <li><strong>Fridge or freezer</strong>: tap the cold room and choose, then type the temperature it is set to. The plan shows it. The list also has a <strong>Walk in freezer</strong>.</li>
        <li><strong>Its door</strong>: the plan shows it open, with the way it swings. Under <strong>Door, as you face it</strong> put it on the left, in the middle or on the right.</li>
        <li><strong>A freezer behind a cold room</strong>: tap the cold room, then <strong>Add a walk in freezer</strong>. It goes behind it, or beside it if there is no room, and you walk to it through the cold room. The two move as a group. You can also put two cold rooms against each other yourself: where the door of one meets the wall of the other, the wall opens.</li>
        <li><strong>A style in one tap</strong>: on the right when nothing is picked, or in a room&apos;s own panel. A style such as Diner, Coffee house or Garden gives a room a new floor, walls and ceiling, and colours its seats, tables, counters and lamps. It goes where guests are, or on the room you pick. Tick <strong>In your brand&apos;s main colour</strong> to have yours in it. Nothing moves, you can change any of it after, and Undo takes it back.</li>
        <li><strong>Signs with your words</strong>: tap neon words, a hanging sign or a pavement sign, type under <strong>What it says</strong> and press Enter. 24 letters at most.</li>
        <li><strong>Doors, toilets, safety and outdoor things</strong>: each has its own group. People come in through glass doors, kitchen doors, strip curtains and roller shutters. A shop front is glass from floor to top that nobody walks through.</li>
        <li><strong>Look around the plan</strong>: drag the floor to move it, pinch or tap plus and minus to come closer.</li>
        <li><strong>Worth a look</strong> says what is outside the room, on top of something else, or a till or kiosk nobody can stand at. You can save anyway.</li>
        <li><strong>Several at once</strong>: tap <strong>Pick several</strong>, then each thing you want, or drag a box round them. More under Several things at once.</li>
        <li><strong>Undo</strong> takes back each step. Nobody else sees anything until you tap <strong>Save changes</strong>.</li>
        <li><strong>Start from another plan</strong> is on the right under <strong>The floor</strong>, while nothing is picked. Its <strong>Saved before</strong> has the last ten plans that were replaced or removed.</li>
      </ul>
      <P>
        Devices keep their places when you move things. If you remove a till that has a device, the page says so before you save.
      </P>

      <H3>Build in 3D</H3>
      <P>Tap <strong>3D</strong> at the top. It looks just like the live restaurant, with your staff standing at their places.</P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Move a thing</strong>: tap it, then drag it over the floor. What hangs on a wall slides along the wall, or over to another one. With a mouse you can drag it straight away.</li>
        <li><strong>Turn it</strong>: pull the round blue handle in front of it, or tap <strong>Turn</strong> over it. <strong>Copy</strong> and <strong>Remove</strong> are there too.</li>
        <li><strong>Lean it</strong>: pull the green handle over it, forward or back. A menu screen that leans a little is easier to read from the queue; its back stays against the wall.</li>
        <li><strong>Tip it on its side</strong>: pull the orange handle beside it. With both you can lay a thing any way round, and it rests on the floor, or on the counter it stands on. <strong>Stand up</strong> puts it upright again. You can type the angles too, in the panel for the thing you picked. Doors, stairs, escalators, lifts and openings always stand straight.</li>
        <li><strong>Add a thing</strong>: pick it on the left. It goes to the nearest free spot to where you look.</li>
        <li><strong>Look around</strong>: drag beside the things to turn the room, pinch or roll the wheel to come closer, and tap the feet to walk inside. On a wide screen, tap the small plan in the corner to go to that spot.</li>
        <li><strong>Hide the staff</strong> is the last button at the bottom.</li>
        <li><strong>A red outline</strong> marks something that is in the way of something else.</li>
        <li>With a keyboard, the arrows move what is picked the way they point in the picture. Escape while you drag puts it back.</li>
      </ul>
      <P>The shape of rooms and walls is changed on the plan: tap <strong>Rooms</strong> and it comes beside the 3D room.</P>

      <H3>Choose tiles, panels and paint</H3>
      <P>
        In 3D, tap the floor or a wall. On the plan, tap <strong>Rooms</strong>, then a room or one of its sides. A wall changes alone;
        <strong> The whole room</strong> takes you to its floor and all its walls at once.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Show ideas</strong> has ready ones to tap, such as white metro tiles, slatted oak, old brick, steel sheets or a checkerboard floor. Change anything about them after.</li>
        <li><strong>Your own</strong>: pick tiles, brick, wood boards, slatted wood, wall sheets or paint, then the pattern, the size, the colours and how shiny it is. Tiles are drawn at their real size.</li>
        <li><strong>Real materials</strong>: terrazzo, marble, concrete, carpet and more for floors and walls. Boards, slats and herringbone can be real oak or walnut: pick it under <strong>Wood</strong>.</li>
        <li><strong>Your own picture</strong>, on a wall or a floor: pick <strong>Picture</strong>, then one from your Media. Say how wide one is: small ones repeat like wallpaper, or tap <strong>As wide as the wall</strong> for one large one.</li>
        <li><strong>Ceiling</strong>: tap a room&apos;s floor to choose plaster, square panels, wood slats or an open one with ducts. You see it when you walk inside.</li>
        <li><strong>Your brand&apos;s colours</strong> come first among the colours. Change them in Brand &amp; theme and the restaurant changes too. Any other colour you pick stays as it is.</li>
        <li><strong>Part of a wall</strong>: tick <strong>Something else in a band</strong> for tiles below and paint above. Say from where up to where, and what runs along its edge. For part of a wall&apos;s length, such as behind the cookers, <strong>Split it in two</strong> first.</li>
        <li><strong>A floor laid at an angle</strong>: straight, at 45 degrees or at 90.</li>
      </ul>
      <P>A plan can have up to 16 different finishes of your own.</P>

      <H3>Tiles, panels or a floor from a photo</H3>
      <P>
        Where you choose what a floor or a wall is made of, tap <strong>From a photo</strong> and take or choose a picture of the real thing. <strong>From Media</strong> takes one you have there already.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Drag the four corners round a piece you have measured. The photo can be taken at a slant: it is laid flat. For tiles, take a few whole ones, from the middle of a joint to the middle of a joint.</li>
        <li>Say what you marked: <strong>Whole tiles or panels</strong>, or <strong>Part of a surface</strong> such as stone or wood, whose edges then fade into each other.</li>
        <li>Type how wide the piece is. The height is worked out; type it too if yours is different. If the photo is dark, tap <strong>Lighter</strong>.</li>
        <li>Pick one of two. <strong>Your photo</strong> is the picture itself, repeated: best for patterned tiles, stone and real wood. <strong>Match it</strong> asks Pepper to set up the same finish from sizes and colours: best for plain tiles, brick, boards, slats and sheets, always sharp, and you can change every part of it.</li>
      </ol>
      <P>
        Pepper sees only the piece you marked, and only when you tap Match it. It says when the match is close but not the same. The piece you use
        is kept in your Media. Raised panels look flatter than they are. Nothing is kept on the floor plan until you save it.
      </P>

      <H3>A thing of your own from photos or a PDF</H3>
      <P>
        When the list has nothing like it, tap <strong>Your own</strong> under Things, then <strong>From pictures or a PDF</strong>. Pepper builds the thing from simple shapes in
        its real size, looks at what it built from four sides, and puts it right.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Add photos of the thing alone: from the front, from a side, and a little from above. If you have its maker&apos;s PDF with drawings and sizes, add that too. You can add several files. <strong>From Media</strong> adds a picture you have there already.</li>
        <li>Of a PDF you see the pages. Tick those that show the thing, or tick none and let Pepper look through them. It is built from six pictures and pages at most.</li>
        <li>With a PDF, tap <strong>Find it and read its sizes</strong>. If there are several things in it, such as an equipment list, say which one: they are built one at a time. For photos of a label or a spec sheet there is <strong>Read its sizes</strong>.</li>
        <li>Check the sizes. Pepper only fills in what is written there, and shows the words it read. Type over any that is wrong: what you type always counts. Without a PDF, type at least one.</li>
        <li>Say where it goes, then tap <strong>Build it</strong>. You see each version as it comes, and what Pepper is putting right. It takes a few minutes. <strong>Stop and keep this one</strong> ends it whenever it is good enough.</li>
        <li>Something still wrong? Write it under <strong>What should be different</strong>, such as &quot;the legs are thinner&quot;, and tap <strong>Change it</strong>. <strong>Back to the one before</strong> undoes that.</li>
        <li><strong>Closest in the list</strong> shows the nearest thing the designer already has, in your size and colours. For ordinary equipment that is often the better one.</li>
        <li>Tap <strong>Add it to the plan</strong>. It goes in the middle of what you see: move it, turn it and colour its parts as you would any other thing.</li>
      </ol>
      <P>
        What Pepper built stays under <strong>Your own</strong>, for the plans of all your venues. <strong>Rename or remove</strong> tidies that list; taking a thing off it
        leaves it on the plans that have it. If you look after some venues only, yours goes on your plan and not on the shared list. The pictures and the PDF are not kept.
      </P>
      <P>
        It is good at boxy things: fridges, ovens, counters, shelves, tables, stands, carts, lamps. Soft or uneven things (a padded armchair, a plant, a statue) come out plain: look in the list,
        or add a 3D model. Short plain words such as SOUP can be on it; logos and brand names are left out. A table built this way has no seats: for guests to sit down, use one from the list.
      </P>
      <P>
        Each look counts towards your group&apos;s AI allowance. Building one thing is up to four looks, and one change is up to three.
      </P>

      <H3>A neon sign from a picture</H3>
      <P>
        Under Things tap <strong>Your own</strong>, then <strong>A neon sign</strong>, and choose a logo, a drawing, or a photo of a neon sign that is on. If your logo is in Media already, tap <strong>From Media</strong>. It is ready in a moment and uses no AI allowance.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>For a photo, drag the four corners round the sign. It can be taken a little from the side: it is laid flat. Straight on, with a dark wall behind it, works best.</li>
        <li>For a logo or a drawing, say where the tubes go: <strong>Along its edges</strong>, or <strong>All of it</strong>. Black turns into white light, as nothing glows black.</li>
        <li>For a photo, <strong>Glow kept from the photo</strong> is best at Tubes only: the sign has a glow of its own here.</li>
        <li>Pick one colour for all of it, or leave its own. Type how wide it is; the height follows.</li>
        <li>Tap <strong>Add it to the plan</strong>. It hangs on a wall. In its panel, <strong>It is on</strong> switches it off and on.</li>
      </ol>
      <P>
        It stays under <strong>Your own</strong> for all your venues, and the sign itself, on nothing, is in your Media. A picture from your computer or phone is not kept. For plain words, <strong>Neon words</strong> under Signs is quicker.
      </P>

      <H3>Your own 3D models</H3>
      <P>
        Many makers of furniture and kitchen equipment have a 3D model of what they sell on their website. If you have one as a GLB file, it stands in your restaurant exactly as they drew it.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Under Things tap <strong>Your own</strong>, then <strong>A 3D model</strong>, and choose the file. It can be up to 100 MB; a large one takes a while to read.</li>
        <li>Look at it from every side by dragging it. If its front isn&apos;t towards you, tap <strong>Turn it</strong>. If it lies on its back or its side, tap <strong>Stand it up</strong>.</li>
        <li>Check its size. Most files say how large the thing is; if this one doesn&apos;t, type its width, depth or height. While <strong>Keep its shape</strong> is ticked the other two follow.</li>
        <li>Say where it goes: on the floor, on a counter, on a wall or from the ceiling.</li>
        <li>Tick that you have the right to use the model, then tap <strong>Add it to the plan</strong>. Free models often come with a condition, such as naming who made them.</li>
      </ol>
      <P>
        It stays under <strong>Your own</strong> for the plans of all your venues, and only your group sees it. If you look after some venues only, it goes on your plan and not on the shared list.
        A model with more detail than a room full of things can show is made simpler. Other kinds of file (OBJ, FBX, SketchUp, STEP) need saving as GLB first, in the program they
        were made with or in Blender, which is free. A model can&apos;t be given other colours, and guests don&apos;t sit on it.
      </P>

      <H3>Start from a drawing of the place</H3>
      <P>
        An architect&apos;s or a kitchen supplier&apos;s plan, a printout you photographed or your own sketch can lie under your floor plan at its real size.
        Trace it, or let Pepper draw the rooms, doors, counters, equipment and tables for you to check.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>For a new plan tap <strong>Start from another plan</strong>, then <strong>Start from a drawing</strong>. To put one under the level you are on, tap <strong>Rooms</strong>, then <strong>From a drawing</strong>.</li>
        <li>Choose a photo, a picture, a PDF or a DXF file. A DWG has to be saved as a DXF or a PDF first, by whoever made it.</li>
        <li>Drag the corners round the floor plan itself: one floor, with the sizes written round it, without the title and the lists. For a photo taken at a slant tap <strong>At a slant</strong> and put each corner on a corner of the sheet.</li>
        <li>Say how large it is. Drag the blue line along something you know the length of, the longest you can find, and type that length. A photo taken at a slant has a green line too, for a length the other way. A DXF file knows its own size: check it.</li>
        <li>Tap <strong>Let Pepper draw it</strong>, which can take a few minutes, or <strong>Trace it yourself</strong>.</li>
        <li>What Pepper read is shown in colour over your drawing. Check the walls first. Write what should be different and tap <strong>Draw it again</strong>, or put it on the plan and move the rest by hand.</li>
      </ol>
      <P>
        Nothing is kept until you tap <strong>Save changes</strong>, and Undo brings back what was there. Stairs, lifts, food lifts and escalators are not read off a drawing: add them yourself.
        If the sizes written on the drawing don&apos;t agree with the line you measured, the page says so before you go on.
      </P>
      <P>
        The drawing stays under that level in the designer, on the plan from above, for people who can change this venue&apos;s floor. Guests and the live restaurant never show it.
        <strong> The drawing under this level</strong>, beside the plan, hides it, moves it, reads it again or takes it away. On a keyboard the arrows move it a centimetre at a time.
      </P>

      <H3>Change the shape of a room</H3>
      <P>Tap <strong>Rooms</strong> on the left, then tap a room on the floor. Its corners, its sides and how long they are show in blue.</P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Move a corner</strong>: drag it. The walls on both sides go with it, and so do the screens, doors and windows on them. A room that shares the corner moves too.</li>
        <li><strong>Add a corner</strong>: tap the plus in the middle of a side. <strong>Take a corner out</strong>: tap it, then <strong>Take this corner out</strong>.</li>
        <li><strong>Type a length or an angle</strong>: tap a side. Drag it to push the wall in or out.</li>
        <li><strong>Curved walls</strong>: tap a corner and <strong>Round it</strong>, or tap a side and <strong>Curve</strong> it. They are made of short straight walls.</li>
        <li><strong>Another room</strong>: pick a shape on the left (rectangle, L, T, U, wedge, many sides or round), or tap <strong>Draw a room</strong> and tap the floor where each corner goes. Tap the first corner again to finish.</li>
        <li><strong>A wall in a room</strong>: add it on the left, then drag it or either end of it. It is drawn low from above, so you see over it, and whole when you walk inside.</li>
        <li><strong>What walls and floors are made of</strong>: tap the room for its floor and all its walls, or a side for its own wall. See <strong>Choose tiles, panels and paint</strong>.</li>
        <li><strong>Doors and windows</strong>: under <strong>Things</strong>, <strong>Doors and windows</strong>. Each makes its own hole in the wall. People walk through doors and doorways, not windows.</li>
      </ul>

      <H3>Add an upstairs, a basement or a mezzanine</H3>
      <P><strong>Levels</strong> is on the right while nothing is picked: tap <strong>Done</strong> on what is picked to see it. You work on one level at a time, and the one under it shows faintly.</P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Add one</strong>: <strong>Level above</strong>, <strong>Level below</strong> or <strong>Mezzanine</strong>. It starts with the same rooms and nothing in them.</li>
        <li><strong>Change it</strong>: its name, how high its ceiling is, and how far its floor is over the street. Drag the levels to put them in another order.</li>
        <li><strong>Copy this level</strong> makes the same again on top, with its things but not its stairs or lifts. <strong>Remove this level</strong> says what goes with it and asks first.</li>
        <li><strong>Look down from one level to the next</strong>: cut a hole in its floor (see <strong>Cut a hole in a floor</strong>).</li>
      </ul>

      <H3>Several things at once</H3>
      <P>A table with its chairs, or a whole line of the kitchen, can be moved in one go, on the plan and in the 3D room.</P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Pick them</strong>: tap <strong>Pick several</strong> at the bottom of the plan (in the 3D room it is the dashed square with the view&apos;s buttons), then each thing you want. Tap one again to take it out.</li>
        <li><strong>A box on the plan</strong>: with <strong>Pick several</strong> on, drag over the plan. It takes what has its middle in the box, but not doors, windows, stairs or lifts: tap those. Two fingers move the plan.</li>
        <li>With a mouse and keyboard, hold Shift and tap or drag instead.</li>
        <li><strong>Move them</strong>: drag any of them, or use the arrows. They keep their places to each other. Things on a counter come along only if you pick them too, and a box does that for you.</li>
        <li><strong>Turn</strong>, <strong>Copy</strong> and <strong>Remove</strong> do it to all of them. Undo takes it back in one step.</li>
        <li><strong>Group them</strong> keeps them together. From then on a tap on one picks them all, and a second tap picks that one alone, so you can change it.</li>
        <li><strong>Ungroup</strong> takes the group apart. To take out one thing, pick it alone and tap <strong>Take it out</strong>.</li>
        <li>A copy of a group is a group of its own.</li>
      </ul>

      <H3>Add a balcony or a terrace</H3>
      <P>A balcony is a small room beside the building with a low glass wall round it. On the plan:</P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap the level it is on, then <strong>Rooms</strong>, then <strong>Rectangle</strong>. Drag it against the outside of the building: it sticks to the wall.</li>
        <li>Drag its outer side to make it as deep as yours, or tap a side and type its length.</li>
        <li>Tap the side against the building and <strong>Take it off</strong>. The building keeps its own wall there.</li>
        <li>For each of the other sides, pick <strong>Glass</strong> under <strong>What it is made of</strong> and type 110 in <strong>Up to, cm</strong>. That is the railing.</li>
        <li>Tap the whole room to name it and to give it a wooden floor.</li>
        <li>Under <strong>Things</strong>, <strong>Doors and windows</strong>, tap <strong>Two glass doors</strong> and drag them onto the building&apos;s wall by the balcony. People then walk out to it.</li>
        <li><strong>Outdoor</strong> has picnic tables, parasols and heaters for it.</li>
      </ul>
      <P>As with every wall, the railing nearest to you is left out from above, so you see over it. Walk inside to see all of it.</P>

      <H3>Add a food lift</H3>
      <P>
        A food lift (a dumbwaiter) takes dishes between floors. It is under <strong>Things</strong>, <strong>Stairs, lifts and floors</strong>, and goes with its back to a wall where there is room.
        Add it once: it is on every floor it goes through, with the hole it needs in each.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Floors it opens on</strong>: tick each one. It goes through the floors between them, with a closed shaft on any you don&apos;t tick. For a floor that isn&apos;t in the list, add its level first.</li>
        <li><strong>Opening starts at</strong>: how high over that floor the opening begins, in centimetres, different on each floor if you like. It is 90 unless you change it, about as high as a counter. Use 0 where trolleys roll in.</li>
        <li><strong>Opening width</strong>, <strong>Opening height</strong> and <strong>Cabin depth</strong>: the size inside. The shaft is a little larger, and the panel says how much floor it takes.</li>
        <li>It opens on the side it faces, the same on every floor. Turn it with <strong>Which way it looks</strong>.</li>
        <li><strong>Worth a look</strong> says when an opening goes over the ceiling, is too high to reach into, or has something in front of it.</li>
      </ul>
      <P>It shows where the lift is. It doesn&apos;t move, and staff in the picture don&apos;t send food in it.</P>

      <H3>Add stairs, an escalator or a lift</H3>
      <P>
        They are under <strong>Things</strong>, <strong>Stairs, lifts and floors</strong>, once there are two levels. Add one once and it is on both levels, with the hole it needs in
        the floor above. Its length follows from how high it climbs.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Stairs</strong>: straight, with a landing, an L or U turn, or a spiral. Say how wide they are and how deep each step is. Macaroonie works out how many steps make them easy to climb.</li>
        <li><strong>Escalator</strong>: up, down, or both side by side. It climbs at 30 degrees, so it needs about 10 metres of floor for one level.</li>
        <li><strong>Lift</strong>: tick every level it stops at, and give the size of its cabin and its door.</li>
        <li><strong>Worth a look</strong> says when it can&apos;t work: steps too high, a cabin too small, something in front of it, no floor where it comes out, or a level nobody can get to.</li>
      </ul>

      <H3>Choose which sides have a balustrade</H3>
      <P>Tap the stairs, and look for these on the right:</P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Balustrade on the stairs, as you go up</strong>: <strong>Both</strong> sides, <strong>Left</strong>, <strong>Right</strong> or <strong>None</strong>.</li>
        <li><strong>Balustrade round the hole</strong> on the floor above: tick the sides that have one, as you see them on the plan, or tap <strong>None of them</strong>. An escalator has this too. There is never one where people step off, against a wall, or where the floor ends.</li>
        <li><strong>What the balustrade looks like</strong>: glass, posts and a hand rail, upright bars, rails along it, or a solid panel.</li>
        <li>Under <strong>Colour of</strong>, pick the steps, the sides, the hand rail, the posts or the panel, and say what each is made of.</li>
      </ul>

      <H3>Put a balustrade anywhere</H3>
      <P>
        Under <strong>Things</strong>, <strong>Stairs, lifts and floors</strong>, tap <strong>Balustrade</strong>, or type railing in <strong>Find a thing</strong>. Drag it where you want it, turn it, and
        type its length and height. Use <strong>Copy</strong> for the next piece. People walk round it. On the edge of a raised floor it stands on that floor.
      </P>

      <H3>Make a wall of any shape</H3>
      <P>Tap <strong>Rooms</strong>, then one of these. They are also under <strong>Things</strong>, <strong>Signs, pictures and dividers</strong>.</P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>A wall shaped from above</strong>: for a filled in corner, a thick corner or an odd pillar. You draw what it covers of the floor.</li>
        <li><strong>A wall shaped from its front</strong>: for a sloping top, a triangle or a slanted end. You draw its face, and say how thick it is.</li>
      </ul>
      <P>On the right is its shape.</P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Drag a corner. The + in a side adds one.</li>
        <li>Tap a corner to type its place, round it off or take it out. Tap a side to curve it.</li>
        <li>On the plan, a wall shaped from above has the same corners to drag once you look from close enough.</li>
        <li><strong>Height</strong> and <strong>Off the floor</strong> are below, and what it is made of: the same finishes, bands and pictures as any wall.</li>
        <li>Move, turn, copy, group and remove it as any other thing. It is cut low with the other walls, and <strong>All walls</strong> shows it whole.</li>
        <li>It can&apos;t have a door or a window in it. Use a plain wall for that.</li>
      </ul>

      <H3>Close the gap beside a wall that leans</H3>
      <P>Where a leaning glass front ends beside a door or a straight wall, a gap stays open: nothing at the floor and wide at the top.</P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap the leaning wall. Under <strong>Close the gap this leaning wall leaves</strong>, tap the end you mean: left and right are as you see it from inside. <strong>Over the opening beside it</strong> closes the gap above a door.</li>
        <li>Or tap a straight wall that stops just before the leaning one, then <strong>Close the gap to the leaning wall</strong>.</li>
        <li>What it adds is made of the wall beside it. Tap it to change that, or its shape.</li>
        <li>A wall shaped from its front that you placed yourself has <strong>Fit its left end</strong> or <strong>Fit its right end</strong> when it faces a leaning wall.</li>
      </ul>

      <H3>Cut a hole in a floor</H3>
      <P>Tap <strong>Rooms</strong>, then the room, then <strong>Cut a hole in this floor</strong>. It is also in the list as <strong>Hole in the floor</strong>.</P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Drag it, turn it, and type its width and depth. <strong>Its shape</strong> is a rectangle or round.</li>
        <li>For any other shape put two or more together. Where they touch they are one hole, with no balustrade between them.</li>
        <li><strong>Balustrade round it</strong>: tick the sides that have one, or none.</li>
        <li>You see the level below through it. On the lowest level it is a dark pit.</li>
      </ul>

      <H3>Raise part of a floor by a step or two</H3>
      <P>Tap <strong>Rooms</strong>, then the room, then <strong>Raise part of this floor</strong>. It is also in the list as <strong>Raised floor</strong>.</P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>How high</strong>: one, two or three steps of 15 cm, or type a height of up to 90 cm.</li>
        <li><strong>Steps on</strong>: the sides people go up. One step high is walked onto from every side.</li>
        <li>It has the same floor as the room. Untick <strong>The same floor as the room</strong> to give it its own.</li>
        <li>Tables, counters and everything else you put on it go up with it, and people walk up onto it.</li>
        <li>For an L shape put two together at the same height: they become one floor.</li>
        <li><strong>Worth a look</strong> says when something stands half on it, or when nobody can get up.</li>
      </ul>

      <H3>Say where each device is</H3>
      <P>
        Under <strong>Where each device is</strong>, pick the till, kiosk or screen at each place on your plan, then
        tap <strong>Save the places</strong>. A place with none picked shows the next device of its kind, so you only
        need to pick the ones that are wrong.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>This only says where a device stands. It shows <strong>On</strong> when the real till, kiosk or kitchen screen is running. In practice there is no real one, so you open it in the picture (below).</li>
        <li>A device is in one place. Pick it somewhere else and it leaves the first.</li>
        <li>A device you switch off, or move to another venue, leaves the picture. It has its place again if it comes back, unless you gave the place to another one.</li>
        <li>A new floor plan keeps the devices whose places are on it too. The page says how many lose their place before you save.</li>
        <li>You need View on Menu screens to place the menu screens.</li>
      </ul>
      <H3>Practice: train staff and try things out</H3>
      <P>
        Beside the venue at the top is a switch: <strong>Live</strong> and <strong>Practice</strong>. Practice is a copy of the venue. Nothing sold there is in your
        real figures, and it sends no email, prints nothing and takes no real card payment.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Pick the venue at the top, then tap <strong>Practice</strong>. The first time, an owner or admin is asked to make it. That takes a moment.</li>
        <li>The <strong>Till PIN</strong> is at the top. It signs in to any till in practice. Staff can use their own PIN there too.</li>
        <li>Tap <strong>Live</strong> to go back. Opening any other page takes you back too: the rest of the office is always your real venues.</li>
      </ol>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Update practice</strong>, beside the switch, brings it up to date from the live venue: its tills, kitchen, signage screens, tables, staff and layout. It asks first. What was sold in practice stays. Owners and admins see it.</li>
        <li><strong>Try out a new layout.</strong> In practice, tap <strong>Change the floor plan</strong>, move things and save. Your live layout stays as it is.</li>
        <li>Update practice only goes one way, from live to practice. If practice has a layout of its own, it is replaced, and kept in the store designer under Saved before.</li>
        <li>No switch at the top? There is no practice restaurant yet, and only an owner or admin can make one. A venue marked <strong>For training</strong> on the Venues page has none.</li>
      </ul>
      <H3>Use the practice layout at the live venue</H3>
      <P>
        Happy with what you tried out? Under <strong>Practice for</strong> your venue, below the picture, the page lists what is different: what is new, gone or moved.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap <strong>Use this layout at</strong> your venue. You need Manage on Store tech.</li>
        <li>Read what changes, then tap <strong>Yes, use it</strong>.</li>
        <li>Changed your mind? Tap <strong>Undo</strong>. Later on, the layout before it is in the store designer under Saved before.</li>
      </ol>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Your real tills, kiosks and screens stay linked and working. Each stands where it does in practice.</li>
        <li>A till or kiosk you added in practice is drawn at the live venue, but it is only a place. Link one of the venue&apos;s own devices to it under <strong>Where each device is</strong>.</li>
        <li><strong>Or ask Pepper</strong>: "What is different in the practice layout?", then "Use the practice layout at Ware". It shows you what changes and waits for your yes.</li>
        <li><strong>Remove practice</strong>, in the same place, takes the practice restaurant away with everything sold there. Your venue stays as it is.</li>
      </ul>
      <H3>Use a till, kiosk or kitchen screen here</H3>
      <P>
        In <strong>practice</strong> you can use the devices in the picture. View on Store tech is enough to play.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap a till, a kiosk or a kitchen screen, in the picture or under <strong>Devices you can use</strong>. It opens large, as the device you picked for that place, with its name and settings. There is no code to type.</li>
        <li>Use it as you would the real one: a till needs a PIN from Till staff and PINs, and a menu to sell from.</li>
        <li>Close it and it goes on running at its place in the picture. Tap it to use it again.</li>
        <li>Tap <strong>Switch it off</strong> when you have finished with it.</li>
      </ol>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>It works like a real device. What it sells is in practice only, and its orders go to the practice kitchen.</li>
        <li><strong>A place with no device yet</strong> says <strong>Not set up</strong>. Tap it, then <strong>Set one up here</strong>: it shows a code, as a new device does. Type the code in the box, give it a name and tap <strong>Link it</strong>. From then on it opens with one tap.</li>
        <li>The two sides of a two sided kiosk are two kiosks: open them one by one.</li>
        <li><strong>Switch it off</strong> is like pulling its plug. Tap it and it starts again.</li>
      </ul>
      <H3>Hang your menu screens</H3>
      <P>
        The picture uses the screens you have on Menu screens. Say which one hangs where, with or without a TV on it. You need Manage on Store tech.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap a menu screen in the picture, or its name under <strong>Screens</strong> below it.</li>
        <li>Tap <strong>Hang another one here</strong>. An empty place asks straight away.</li>
        <li>Pick one of your screens. It says what that one shows and where it hangs now.</li>
        <li>Tap <strong>Hang it here</strong>. If it hung somewhere else, the two change places. The others stay where they are.</li>
      </ol>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>A wall</strong> hangs in one go: pick it by its name at the top of the list. Its screens go side by side and each shows its own part. The row in the picture needs as many screens as the wall is wide. A wall with more than one row is hung screen by screen. A blue label with the wall&apos;s name marks each screen that is part of one.</li>
        <li><strong>Made one here to try it out?</strong> When you hang a real one in its place, tick <strong>Delete it too</strong> and the one you don&apos;t need goes.</li>
        <li>This only says where they hang in the picture. What your TVs show doesn&apos;t change.</li>
        <li><strong>In practice</strong>, your real screens, boards, playlists and walls are there too. Are some missing? Tap <strong>Update practice</strong> at the top.</li>
      </ul>
      <H3>Set up a menu screen here</H3>
      <P>
        You don&apos;t need a TV or a code. It works in live and in practice. You need Manage on Menu screens.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap an empty menu screen in the picture, or its place under <strong>Screens</strong> below it. If you have screens already, tap <strong>Set up a new one</strong>.</li>
        <li>Give it a name and pick what it shows: a <strong>menu</strong>, the <strong>order numbers</strong>, or a board or playlist you have made. A menu has to be published first.</li>
        <li>For a menu, pick the whole of it or one part, such as Drinks. With three screens in a row, give each its own part.</li>
        <li>Tap <strong>Set it up</strong>. It shows in the picture at once.</li>
      </ol>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>From a menu it makes a board for you, with the words as large as fit. Prices follow the menu when you publish it. Change how the board looks on Boards, under Menu screens.</li>
        <li>If the menu is too long for one screen, the page says which parts were left off.</li>
        <li><strong>Change what it shows</strong> or <strong>Take it away</strong>: tap the screen again.</li>
        <li><strong>To put it on a real TV</strong>, open Menu screens. The screen is there, marked Not linked. Link a device to it and the TV shows the same. From then on you change it there.</li>
        <li>No place for one? Add <strong>Menu screens</strong> to your floor plan first.</li>
      </ul>
      <H3>Use a real device at a live venue</H3>
      <P>
        You can also open a till, a kiosk or a kitchen screen for a venue that is trading, from the office. It is an extra one of your own.
        The devices in the restaurant carry on as they are. You need Manage on Store tech.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Pick the venue at the top. Tap a place under <strong>Use a real device here</strong>, or in the picture.</li>
        <li>Tap <strong>Open a real till</strong> (or kiosk, or kitchen screen). It shows a code.</li>
        <li>Type the code in the box, give it a name, such as Office till, and tap <strong>Link it</strong>.</li>
        <li>Next time, tap <strong>Open Office till</strong>. On the same computer there is no code to type.</li>
      </ol>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>It is real.</strong> What you sell on it is in the venue&apos;s sales, its orders go to the kitchen, and a dish you finish on a kitchen screen is finished in the kitchen too. It says <strong>Real till</strong> while it is open.</li>
        <li>A new one has no card machine and no receipt printer. To give it one, open its settings in Store tech.</li>
        <li>On another computer it asks for its code again, and stops on the first one.</li>
        <li>It is in Store tech with the venue&apos;s other devices, marked as used from the live restaurant. Take it off there when you no longer need it. Nobody is told it is offline while it is closed.</li>
        <li>To try things out, switch to <strong>Practice</strong> instead.</li>
      </ul>
      <P>
        The people come a moment after the room the first time you open the page. The light settles a moment later too, and again after you change the floor plan or go to another level. An older tablet may show a simpler picture: no reflections in the floor and no glow, with softer shadows or none, and no steam. If a browser can&apos;t draw 3D at all, the
        page says so, and the list of screens below still works.
      </P>
      <H3>Practise together</H3>
      <P>
        Several people can work in the same practice restaurant at once, each on their own computer or tablet: one at the till, one ordering
        at a kiosk, one in the kitchen. Everyone opens this page at the same venue, taps <strong>Practice</strong> and then a different device.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>An order put through at the till shows on the kitchen screen the other person has.</li>
        <li>The page says who has each device. Tap one someone has to <strong>Take it over</strong>: it opens for you and closes for them.</li>
        <li>Each person needs a login to open this page. On a till they sign in with the PIN at the top, or their own.</li>
      </ul>
      <H3>Staff and customers that run by themselves</H3>
      <P>
        In practice, under the picture, tap <strong>Start them</strong>. Customers come in, order at a till or a kiosk and pay. Staff take
        the orders, cook them and hand them over. Choose <strong>Quiet</strong>, <strong>Steady</strong> or <strong>Busy</strong> for how often a customer comes.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Take someone&apos;s place</strong>: open a till, a kiosk or a kitchen screen, and that job is yours. The rest go on by themselves. The page says which are yours.</li>
        <li><strong>Give it back</strong>: switch it off, and it runs by itself again. If you only close the page, that takes five minutes.</li>
        <li><strong>What each device says</strong>: <strong>Yours</strong> is open here, <strong>Runs by itself</strong> is worked by the simulated staff and customers, <strong>Off</strong> is doing nothing, and <strong>Not set up</strong> is a place with no device yet: tap it to set one up.</li>
        <li><strong>On a kiosk</strong>, order as a customer would. Choose to pay at the counter, and the till takes the money.</li>
        <li><strong>On a till</strong>, customers line up for you, three at most. The card by the till says what the first one wants and how they pay. Put it through: the next order you send or take money for is theirs. The card then says whether it was right. Kiosk customers who pay at the counter are on the till too.</li>
        <li>A customer nobody serves leaves after about four minutes. In the picture, tap one who <strong>wants to order</strong> to see what they want.</li>
        <li>They stop when nobody has this page open, and go on when you come back the same day.</li>
      </ul>
      <P>Their orders are on the practice kitchen screens, and nowhere else.</P>

      <InfoBox type="info">Looking changes nothing at your venue: a tap on a kitchen screen you only look at does nothing. Only a device marked Real, or one in practice, does something.</InfoBox>
    </section>
  )
}
