// The Reviews page in words: the sentence that says what waits, a review's
// state, the question before a whole list goes on the website, and Google.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { siteWords, reviewsSentence, filterTabs, reviewState, putAllQuestion, fetchProblem, fetchLine } from '../../admin/src/components/website/reviewsWords.js'

test('the sentence says what waits first (counts come as text)', () => {
  assert.equal(reviewsSentence(undefined), ' ')
  assert.equal(reviewsSentence({ total: '0' }), 'No reviews yet.')
  assert.equal(reviewsSentence({ total: '0' }, 'Thai Ware'), 'No reviews of Thai Ware yet.')
  assert.equal(reviewsSentence({ total: '19', to_check: '2', approved: '14', avg_rating: '4.6' }), '2 to check. 14 of 19 are on the website, 4.6 stars on average.')
  assert.equal(reviewsSentence({ total: '3', to_check: '0', approved: '3', avg_rating: '5.0' }), 'All 3 are on the website, 5 stars on average.')
  assert.equal(reviewsSentence({ total: '4', to_check: '4', approved: '0', avg_rating: null }), '4 to check. None of the 4 are on the website.')
  assert.equal(reviewsSentence({ total: '1', to_check: '0', approved: '1', avg_rating: '1.0' }), 'It is on the website, 1 star on average.')
})

test('the filter says how many wait', () => {
  assert.deepEqual(filterTabs({ to_check: '2' }).map(t => t.label), ['All', 'To check, 2', 'On the website', 'Not on it'])
  assert.equal(filterTabs(null)[1].label, 'To check')
})

test('a review stands in one of three ways', () => {
  assert.equal(reviewState({ is_approved: true }).label, 'On the website')
  assert.equal(reviewState({ is_approved: false, checked_at: null }).label, 'To check')
  assert.equal(reviewState({ is_approved: false, checked_at: '2026-02-01', source: 'push', review_text: null }).label, 'Stars only')
  assert.equal(reviewState({ is_approved: false, checked_at: '2026-12-01' }).label, 'Kept off')
  assert.equal(siteWords('google'), 'on Google')
  assert.equal(siteWords('manual'), 'told to us')
})

test('the question before a whole list goes on the website names the ones kept off and the low ones', () => {
  assert.equal(putAllQuestion([{ id: 1, is_approved: true }]), null)
  const q = putAllQuestion([
    { id: 1, is_approved: true }, { id: 2, is_approved: false, checked_at: null, rating: 5 },
    { id: 3, is_approved: false, checked_at: 'x', rating: 2 }, { id: 4, is_approved: false, checked_at: null, rating: 4 },
  ])
  assert.deepEqual(q.ids, [2, 3, 4])
  assert.equal(q.title, 'Put these 3 reviews on the website?')
  assert.equal(q.text, '1 of them someone chose to keep off. 1 has 3 stars or fewer.')
  assert.match(putAllQuestion([{ id: 1, is_approved: false, checked_at: null, rating: 5 }]).text, /Reviews block/)
})

test('fetching from Google: running, failed and done, never the server\'s own words', () => {
  const when = () => 'today at 14:05'
  assert.match(fetchProblem('APIFY_API_KEY is not configured on this server'), /Macaroonie support/)
  assert.equal(fetchProblem('Venue not found'), 'Venue not found')
  assert.equal(fetchLine(null, when), null)
  assert.equal(fetchLine({ status: 'running', venue_name: 'Ware' }, when).busy, true)
  assert.equal(fetchLine({ status: 'failed', error_message: 'Apify run FAILED', finished_at: 'x' }, when).text, 'Reviews couldn\'t be fetched from Google, today at 14:05. Try again in a while.')
  const now = Date.parse('2026-12-23T15:00:00Z')
  const done = { status: 'done', venue_name: 'Ware', result_count: 12, finished_at: '2026-12-23T14:05:00Z' }
  assert.equal(fetchLine(done, when, now).text, '12 reviews fetched from Google for Ware, today at 14:05.')
  assert.equal(fetchLine({ ...done, finished_at: '2026-12-20T14:05:00Z' }, when, now), null)
})
