// src/lib/todayVenue.js
//
// The venue Today shows on this browser (Home, the phone's Today and Capture, and
// Pepper on the phone): one choice, kept here.

const KEY = 'maca_today_venue'

export function readVenue() { try { return localStorage.getItem(KEY) || '' } catch { return '' } }
export function keepVenue(id) { try { id ? localStorage.setItem(KEY, id) : localStorage.removeItem(KEY) } catch { /* private mode */ } }
