// shared/testing/links.js
//
// The Testing page's addresses of a suite, a file and a test's own view
// (docs/TESTING.md Part 2, C4 and C9): one copy for the pages
// (admin/src/components/testing/words.js, which keeps the filters) and the
// weekly mail's links (api/src/services/testingWeekly.js), so the two can
// never drift apart. The testing area's file; plain ESM with no imports.

/** A suite's page: /testing/tests/<suite>, with a query string kept after it. */
export function suiteLink(suite, search = '') {
  return '/testing/tests/' + encodeURIComponent(suite) + search
}

/** A file's page: its path after the suite, each part encoded, with a query string kept after it. */
export function fileLink(suite, file, search = '') {
  return '/testing/tests/' + encodeURIComponent(suite) + '/' + String(file).split('/').map(encodeURIComponent).join('/') + search
}

/**
 * A test's own view: its file's page with the test open, ?test=<name>, or
 * ?line=<line> for a Windows check (check texts repeat in a script, so a
 * check is found by its line). `keep` is [key, value] pairs put first (the
 * pages' filters).
 */
export function testLink(suite, file, { name, kind = 'test', line = null }, keep = []) {
  const q = new URLSearchParams(keep)
  if (kind === 'check' && line) q.set('line', String(line))
  else q.set('test', name)
  return fileLink(suite, file) + '?' + q.toString()
}
