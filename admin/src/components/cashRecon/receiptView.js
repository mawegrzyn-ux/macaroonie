// src/components/cashRecon/receiptView.js
//
// Where a receipt's picture is in the viewer (ReceiptViewer.jsx): the sums
// only, no React and no "@/" imports (api/test/cash-receipts.test.mjs reads it).
//
// A view is { scale, x, y, turn }: screen pixels to one of the picture's, how
// far its middle is from the stage's, and quarter turns clockwise.
//   pic, stage   { w, h } of the picture (as it is stored) and of its place

/** A receipt opens no wider than this, however wide the screen. */
export const READ_WIDE = 560
const BIGGER = 2 // a small picture is made at most this much bigger to fit

const turned = (pic, turn) => (turn % 2 ? { w: pic.h, h: pic.w } : pic)

/** The scale at which all of it shows. */
export function wholeScale(pic, stage, turn = 0) {
  const t = turned(pic, turn)
  return Math.min(stage.w / t.w, stage.h / t.h, BIGGER)
}

/** The scale at which it can be read: as wide as the stage, or as READ_WIDE. */
export function readScale(pic, stage, turn = 0) {
  return Math.max(wholeScale(pic, stage, turn), Math.min(Math.min(stage.w, READ_WIDE) / turned(pic, turn).w, BIGGER))
}

/** A long thin receipt, too small to read when all of it shows. */
export const isLong = (pic, stage, turn = 0) => readScale(pic, stage, turn) > wholeScale(pic, stage, turn) * 1.5

export const mostScale = (pic, stage, turn = 0) => Math.max(4, readScale(pic, stage, turn) * 6)

/** The view held on the stage: a picture smaller than it sits in the middle, a bigger one never leaves a gap. */
export function hold(view, pic, stage) {
  const scale = Math.min(mostScale(pic, stage, view.turn), Math.max(wholeScale(pic, stage, view.turn), view.scale))
  const t = turned(pic, view.turn)
  const over = (size, room) => Math.max(0, (size * scale - room) / 2)
  const ox = over(t.w, stage.w), oy = over(t.h, stage.h)
  const within = (v, o) => (o ? Math.min(o, Math.max(-o, v)) : 0)
  return { scale, x: within(view.x, ox), y: within(view.y, oy), turn: view.turn }
}

/** All of it. */
export const whole = (pic, stage, turn = 0) => hold({ scale: wholeScale(pic, stage, turn), x: 0, y: 0, turn }, pic, stage)
/** Wide enough to read, from its top. */
export const toRead = (pic, stage, turn = 0) => hold({ scale: readScale(pic, stage, turn), x: 0, y: Infinity, turn }, pic, stage)
/** As it opens: a long one ready to read, any other whole. */
export const opening = (pic, stage, turn = 0) => (isLong(pic, stage, turn) ? toRead : whole)(pic, stage, turn)

/** `by` times as big, the point `at` (from the stage's middle) staying where it is. */
export function zoomed(view, by, at, pic, stage) {
  const { scale } = hold({ ...view, scale: view.scale * by }, pic, stage)
  const k = scale / view.scale
  return hold({ ...view, scale, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k }, pic, stage)
}
