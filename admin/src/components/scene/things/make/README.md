# How the things of the store designer are made

Run by hand on a developer's computer. The page and the build never run any of it.

## The things that come from files

`make.mjs` makes `../files/*.bin` and `../register.json` from free models of Poly Haven (CC0 1.0: any use, no credit
asked; https://polyhaven.com/license). For each: fewer triangles, pictures of 512 points or less, cut into parts that can
have a colour of their own. `THINGS` in it says where each comes from, how many triangles it may keep and how it is cut.

1. In a folder outside the repository, one folder a model with its `<name>.gltf`, `.bin` and `textures/` at 1K, as
   https://api.polyhaven.com/files/<name> lists them (`gltf`, `1k`). Never run anything from inside it.
2. In another: `npm install @gltf-transform/core@4 meshoptimizer@1 sharp`.
3. `node make.mjs <folder of step 1> <folder of step 2> [name ...]`

Before a new one goes in, read its licence and look at it: no badge, no writing, not a maker's known design, front to
+z. Then its line in `shared/scene/things.js` (the kind is the file's name), its picture below, and a look at both ready
made plans. `shared/test/scene-things.test.mjs` checks the files, the register, the sizes and the pictures.

A file: the length of its head (4 bytes), the head in JSON (`size` in metres, `looks` with their pictures, `sets` of
triangles by part), then the data it points into. `three/models.js` reads it.

## The surfaces

`surfaces.mjs` makes `../surfaces/*.webp`, `../surfaces.webp` (small ones for the picker) and `../surfaces.json` (the register) from
Poly Haven and ambientCG, both CC0 1.0. `FROM` in it says what each is made from and how it is changed; `STUFFS` in
`shared/scene/stuffs.js` has its name and its true size. `node surfaces.mjs <Poly Haven folder> <ambientCG folder> <folder with sharp>`:
a folder a surface in each, with `colour.jpg`, `normal.jpg`, `rough.jpg` (Poly Haven, 1K) or `Color.jpg`, `NormalGL.jpg`,
`Roughness.jpg` (ambientCG, 1K). `shared/test/scene-stuffs.test.mjs` checks them.

## The pictures of the list

`node pictures.mjs <folder with sharp>` draws every thing in `things.js` with the live restaurant's own code and writes
`../pictures.webp` (one sheet) and `../pictures.json`. Run it after a thing is added, moved in the list or looks
different. It needs `npm install` in `admin/`, and Playwright with its Chromium.
