/**
 * Whether a food safety reading is inside its limits: true, false, or null
 * with no reading. A limit left empty isn't checked.
 *
 * Both sides are made numbers here: postgres.js reads a numeric column as
 * text, and as text '12.0' is less than '8.0', so a fridge at 12 degrees was
 * marked in range once someone wrote what they did about it (23 Dec 2026).
 */
export function withinRange(temp, min, max) {
  if (temp == null) return null
  const t = Number(temp)
  if (min != null && t < Number(min)) return false
  if (max != null && t > Number(max)) return false
  return true
}
