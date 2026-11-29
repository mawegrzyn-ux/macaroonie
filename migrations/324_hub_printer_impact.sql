-- 324: impact (dot-matrix) printers (29 Nov 2026).
--
-- Receipt designs can print a logo and a QR code (shared/pos/ticketGraphics.js),
-- sent as raster pictures. An impact printer (an Epson TM-U220, a Star SP700)
-- has no raster command: the pictures would come out as stray characters or
-- not at all. impact = true leaves logos and QR codes off that printer's
-- tickets: the venue hub skips them (hub/src/escpos.js render()), and so do
-- the print jobs made for it (shared/pos/printing.js jobsForEvent()) and a
-- till printing to it in its browser.

ALTER TABLE pos_printers
  ADD COLUMN IF NOT EXISTS impact boolean NOT NULL DEFAULT false;
