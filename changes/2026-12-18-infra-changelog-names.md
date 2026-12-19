# Developers: the changelog lists every change file

- `node scripts/changelog.mjs` left out, without a word, every file in `changes/` whose name had a digit in it: eleven changes, among them the five Sales import phases, two gift voucher fix rounds and four simulator waves. They are now listed.
- A file the script still can't read, one not named `YYYY-MM-DD-<area>-<slug>.md` in lower case letters, digits and hyphens, is named in a warning, and the API tests fail on one.
- No migration.
