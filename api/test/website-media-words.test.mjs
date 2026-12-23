// The Media page and the picture window in words
// (admin/src/components/media/mediaWords.js): what is there, what a file was
// added for, why one can't be added, and what deleting does. No database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  LIMITS, SHAPES, addedFor, deleteWords, duplicateWords, fileProblem, fileWords, filesWords, folderDeleteWords, kindWord, mediaSentence, notUploaded, sizeWords,
} from '../../admin/src/components/media/mediaWords.js'

const pic = { mimetype: 'image/jpeg' }, clip = { mimetype: 'video/mp4' }
const file = (name, type, size = 1000) => ({ name, type, size })

test('what is there', () => {
  assert.equal(filesWords([pic]), '1 picture')
  assert.equal(filesWords([clip, clip]), '2 videos')
  assert.equal(filesWords([pic, pic, clip]), '2 pictures and 1 video')
  assert.equal(mediaSentence({ items: [pic, pic], folders: 0 }), '2 pictures.')
  assert.equal(mediaSentence({ items: [pic, pic, clip], folders: 2 }), '2 pictures, 1 video and 2 folders.')
  assert.equal(mediaSentence({ items: [pic, pic], folders: 1, more: true }), 'The newest 2 pictures and 1 folder.')
  assert.match(mediaSentence({ items: [], folders: 0 }), /^The pictures and videos for/)
  assert.equal(mediaSentence({ items: undefined }), ' ')
})

test('a file in a line', () => {
  assert.equal(sizeWords(500), '1 KB')
  assert.equal(sizeWords(84 * 1024), '84 KB')
  assert.equal(sizeWords(LIMITS.image), '12 MB')
  assert.equal(fileWords({ ...pic, width: 1200, height: 800, bytes: 84 * 1024 }), 'JPG picture, 1200 by 800, 84 KB')
  assert.equal(fileWords({ mimetype: 'image/svg+xml', width: null, height: null, bytes: 2048 }), 'SVG picture, 2 KB')
  assert.equal(kindWord('image', 2), 'pictures')
  assert.equal(kindWord('all'), 'file')
})

test('what a file was added for has words, also a kind nobody named', () => {
  assert.equal(addedFor('shared'), 'Anywhere')
  assert.equal(addedFor('menu:item'), 'Dishes')
  assert.equal(addedFor('hs_action_log'), 'Health and safety')
  assert.equal(addedFor('website:hero'), 'Website, big picture')
  assert.equal(addedFor('website:some_new-block'), 'Website, some new block')
  assert.equal(addedFor(null), 'Anywhere')
})

test('why a file can\'t be added', () => {
  assert.equal(fileProblem(file('a.jpg', 'image/jpeg'), 'image'), null)
  assert.equal(fileProblem(file('favicon.ico', ''), 'image'), null)
  assert.equal(fileProblem(file('a.mp4', 'video/mp4'), 'all'), null)
  assert.match(fileProblem(file('IMG_1.HEIC', 'image/heic'), 'image'), /iPhone photo/)
  assert.match(fileProblem(file('IMG_1.HEIC', ''), 'all'), /iPhone photo/)
  assert.match(fileProblem(file('notes.pdf', 'application/pdf'), 'image'), /^A picture is a JPG/)
  assert.match(fileProblem(file('notes.pdf', 'application/pdf'), 'all'), /a video an MP4 or WebM\.$/)
  assert.match(fileProblem(file('a.mp4', 'video/mp4'), 'image'), /a picture goes here/)
  assert.match(fileProblem(file('a.jpg', 'image/jpeg'), 'video'), /isn't a video/)
  assert.equal(fileProblem(file('a.mov', 'video/quicktime'), 'video'), 'A video is an MP4 or WebM file.')
  assert.equal(fileProblem(file('a.jpg', 'image/jpeg', 18 * 1024 * 1024), 'image'), 'It is 18 MB. A picture can be 12 MB at most.')
  assert.equal(fileProblem(file('a.mp4', 'video/mp4', 18 * 1024 * 1024), 'all'), null)
})

test('an upload that failed says what to do', () => {
  assert.equal(notUploaded({ status: 422, body: { error: 'That file isn\'t an .ico picture.' }, message: 'x' }), 'Not uploaded. That file isn\'t an .ico picture.')
  assert.equal(notUploaded(new TypeError('Failed to fetch')), 'Not uploaded. Check the internet connection and try again.')
})

test('a file like one that is there', () => {
  const there = { id: 1, filename: 'soup.jpg', hash: 'h' }
  assert.equal(duplicateWords(file('new.jpg', 'image/jpeg'), [there], 'h').text, 'It is in Media as soup.jpg.')
  assert.equal(duplicateWords(file('new.jpg', 'image/jpeg'), [there], 'h').same, there)
  const other = duplicateWords(file('soup.jpg', 'image/jpeg'), [there], 'other')
  assert.equal(other.same, null)
  assert.equal(other.title, 'There is already a soup.jpg')
  assert.equal(duplicateWords(file('soup.jpg', 'image/jpeg'), [{ ...there, hash: null }], null).same, null)
})

test('deleting says what goes', () => {
  assert.match(deleteWords(1), /^It goes from every page.*can't be undone\.$/)
  assert.match(deleteWords(3), /^They go from .* shows them/)
  assert.match(folderDeleteWords(1), /^The file in it stays in Media, in no folder\./)
  assert.match(folderDeleteWords(4), /^The 4 files in it stay in Media/)
  assert.match(folderDeleteWords(0), /^It is empty\./)
})

test('the shapes to crop to start with the picture\'s own', () => {
  assert.equal(SHAPES[0].value, null)
  assert.ok(SHAPES.slice(1).every(s => s.value > 0))
})
