# How the people of the live restaurant are made

`make.py` makes the 16 people in this folder's parent: `people.bin` (shapes), `skins.webp`,
`cloth.webp` and `veil.webp` (pictures) and `layers.json` (which picture is whose). It runs on a
developer's computer, by hand, only when somebody changes how they look. The page and the build
never run it.

## Where the shapes come from

MakeHuman's own bodies, faces, skins, hair and clothes: free for any use, with no credit asked
(CC0 1.0), released in September 2020 by Data Collection AB, Joel Palmius and Jonas Hauquier. They
are taken from the npm package `ara3d-data` 1.4.0, whose `assets/LICENSE.txt` says the same.

Used: MakeHuman's core assets, and from its community's packs, which are CC0 1.0 too, one hairstyle
(`toigo_blunt_bob`) and the jacket the coats are made from (`toigo_male_double-breasted_suit` and the
women's), all by Margaret Toigo. Not used: the motion capture in the package, which has
terms of its own and may not be resold. How they move is our own
(`three/person.js`).

The people are nobody: each body and face is a mix of MakeHuman's shapes with a few features moved.
MakeHuman's own mark on the shirts is painted over.

## Running it

1. In an empty folder outside the repository: `npm pack ara3d-data@1.4.0`, and unpack it.
2. In another: `npm install meshoptimizer@0.24` (MIT; fewer points where a shape is plain).
3. Python 3 with numpy and Pillow, then from here:
   `python3 -I make.py <unpacked>/package/assets <folder of step 2>`

It takes about a minute and a half and writes over the five files, which are committed together. With
names after the two folders (`make.py ... tom staff1`) it makes only those, for a quick look:
never commit that.

## What only some wear

Glasses, backpacks and beards are made in `make.py` to fit each person; a coat is the jacket made longer
and moved clear of the clothes under it. They are kinds of their own (`GROUPS`), so the page draws only
the ones somebody has. `BEARDS` says how each man's grows. Nobody in `JACKETS` gets a coat: what they
wear is one already.

## Changing somebody

`CAST` in `make.py` has a line a person: body, skin, hair, eyes, brows, clothes and shoes. `TALL` is
their height and `HUES` the colours their hair may have. A new guest or member of staff is a line in
each. Colours of clothes aren't here: `lookOf()` in `shared/scene/people.js` picks them.
