// The colours and looks the things on a floor plan are drawn in (kinds.js,
// cooking.js): a look is [finish, tint], the finish one of materials.js's.

export const C = {
  steel: 0xe2e6e9, steelDark: 0x868d94, black: 0x202026, white: 0xe9e3d8, brass: 0xc08a3e, card: 0xb58a55,
  red: 0xb5301f, amber: 0xe39a2c, green: 0x3f7a45, brown: 0x6f3418, cream: 0xeed79a, terracotta: 0x9a5638, leaf: 0x47773b, fries: 0xe6ad48, oil: 0xd08a1c,
}
export const FOOD = [C.red, C.amber, C.brown, C.cream, 0x7f9e3a, 0xd8582c, 0xf2ecd9]
export const BOTTLES = [0x8c1d14, 0x1f5a34, 0xd08a1c, 0x27506e, 0x5a2a12]

/** A number between 0 and 1 for a place, the same every time. */
export const luck = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + 7.7) * 43758.5453; return v - Math.floor(v) }

export const STEEL = ['steel', C.steel]
export const METAL = ['metal', C.steelDark]
export const DARK = ['matte', C.black]
export const BLACK = ['satin', C.black]
export const WHITE = ['satin', C.white]
export const GREY = ['satin', 0xb9bcc0]
export const PLATINUM = ['satin', 0xd3d0ca]
export const glow = colour => ['glow', colour]
