// src/components/foodSafety/shared.jsx
//
// What other pages use of food safety: Food safety's own tabs, the H&S
// dashboards' widgets (office and phone), the form sheet and the receiving
// form. One implementation of each kind of check, never two. The parts are in
// the files beside this one: readings.jsx (fridges, freezers and holding),
// deliveries.jsx, cooking.jsx, review.jsx (readings out of range), parts.jsx
// (the temperature box and keypad) and safetyWords.js (the words and counts).
// They only record: everything they are set up with is in H&S settings
// (components/hs/HsSetup.jsx).

export { TempChecksTable, HoldChecksTable, TYPE_LABELS, useReadings } from './readings'
export { DeliveryChecksPanel, DeliveryChecksBoard } from './deliveries'
export { CookingChecksPanel } from './cooking'
export { EndOfDayReview, CorrectiveActionsPanel, useUnresolvedReadings } from './review'
export { TempKeypadModal } from './parts'
export { timeLabel } from './safetyWords'
