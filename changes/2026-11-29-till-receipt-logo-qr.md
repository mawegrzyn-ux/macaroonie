# Logos and QR codes on receipts

- Receipt designs (Store tech → Receipt & ticket designer) have two new parts. **Logo**: pick a picture from the Media library or drop one on the box, choose its width (20 to 72 mm) and where it lines up, and whether shading prints as dots; the preview shows it exactly as the printer will print it, in black and white.
- **QR code**: type a link or any words with the receipt's values in braces, such as https://yoursite.com/visit?loc={venue_name}&r={check_no}. Tap a value to put it in: location name and address, check and order numbers, table, customer name, order type, tent, covers, who served, date, time, total, VAT number, your website's address, and on kiosk orders the receipt's own page. In a link the values are made safe for it. Pick its size, where it lines up and its error correction. A venue can have its own QR code words.
- The designer says how big and dense the code comes out with the example order, warns when it gets hard for phones to read (long words, or squares too small), points out values it doesn't know, and reminds you that a check or order number in a link can be guessed.
- **Test print** under the preview prints the saved design on a printer you pick, through the venue hub or the till it is plugged into.
- Every printer prints the same logo and code: the venue hub sends them as pictures to Epson-style and Star printers, and tills, kiosks and the Android app print them in their print page. The receipt page a kiosk guest opens shows them too; the receipt email shows the QR code's link as words.
- Printers have a new setting, **Impact (dot-matrix) printer** (Store tech → Printers → Edit): such a printer can't print pictures, so logos and QR codes are left off its tickets.
- Kitchen tickets don't have logos or QR codes.
- Migration 324 (`pos_printers.impact`).
