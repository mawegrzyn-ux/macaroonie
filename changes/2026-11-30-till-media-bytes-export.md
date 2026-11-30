# Gift vouchers groundwork: the Media library picture reader is shared

- Nothing changes on screen or on printed receipts. The part of the receipt designer that reads a Media library picture (from this server's uploads folder or the S3 bucket) can now be used by the gift vouchers' print files, which put the card's pictures straight into the PDF (`mediaBytes()` in `api/src/services/printDesignSvc.js`, `docs/VOUCHERS.md` section 8).
- No migration.
