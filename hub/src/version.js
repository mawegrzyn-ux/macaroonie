// hub/src/version.js
//
// The hub's version in the source. An installed copy reports the version in
// its release.json instead (the cloud adds a hash of the files to it), see
// hubVersion() in update.js.
//
// Raised when the cloud must tell an older hub that hub first is off
// (api/src/services/hubFirstSvc.js): 1.3.0 keeps the kitchen flow in use
// (HUB_FLOWS_FROM), 1.4.0 passes gift voucher events to the cloud
// (HUB_VOUCHERS_FROM, 19 Dec 2026).

export const VERSION = '1.4.0'
