import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  IMAGE_MAKERS, IMAGE_MAKER_KEYS, IMAGE_SHAPES, PROMPT_MAX,
  isImageMaker, imageMakerLabel, cleanModel, pickMaker, pictureFileName, keyHint,
} from '../imageMakers.js'

test('the makers, in the order Pepper tries them, each with its words for every shape', () => {
  assert.deepEqual(IMAGE_MAKER_KEYS, ['openai', 'gemini', 'grok'])
  for (const shape of Object.keys(IMAGE_SHAPES)) {
    assert.ok(IMAGE_MAKERS.openai.sizes[shape], 'openai ' + shape)
    assert.ok(IMAGE_MAKERS.gemini.ratios[shape], 'gemini ' + shape)
  }
  assert.equal(IMAGE_MAKERS.grok.ownShape, true)
  for (const m of Object.values(IMAGE_MAKERS)) assert.ok(m.models.includes(m.defaultModel))
  assert.equal(isImageMaker('gemini'), true)
  assert.equal(isImageMaker('toString'), false)
  assert.equal(imageMakerLabel('grok'), 'Grok (xAI)')
  assert.equal(imageMakerLabel('nope'), 'An image maker')
  assert.ok(PROMPT_MAX <= 2000, 'a card field holds the instructions')
})

test('a model name typed on the Platform page', () => {
  assert.equal(cleanModel(' gpt-image-1 '), 'gpt-image-1')
  assert.equal(cleanModel('models/gemini-2.5-flash-image:latest'), 'models/gemini-2.5-flash-image:latest')
  assert.equal(cleanModel('two words'), '')
  assert.equal(cleanModel('x'.repeat(81)), '')
  assert.equal(cleanModel(null), '')
})

test('which maker: the one asked for, else the group\'s first choice, else the first in order', () => {
  assert.equal(pickMaker([]), null)
  assert.equal(pickMaker(null), null)
  assert.equal(pickMaker([{ provider: 'grok' }, { provider: 'gemini' }]), 'gemini')
  assert.equal(pickMaker([{ provider: 'openai' }, { provider: 'grok', is_default: true }]), 'grok')
  assert.equal(pickMaker([{ provider: 'openai' }, { provider: 'grok', is_default: true }], 'openai'), 'openai')
  assert.deepEqual(pickMaker([{ provider: 'openai' }], 'gemini'), { missing: 'gemini' })
  assert.equal(pickMaker([{ provider: 'dalle' }]), null, 'an unknown maker is no maker')
})

test('a made picture\'s file name and a key\'s hint', () => {
  assert.equal(pictureFileName('', 'Red velvet macarons on a white plate, soft morning light', 'image/png'), 'red-velvet-macarons-on-a-white-plate.png')
  assert.equal(pictureFileName('Café Crème!', 'ignored', 'image/jpeg'), 'cafe-creme.jpg')
  assert.equal(pictureFileName(null, '!!!', 'image/webp'), 'picture.webp')
  assert.equal(pictureFileName('', 'Supercalifragilisticexpialidocious-and-then-some-more-words-here', 'image/png').length <= 64, true)
  assert.equal(pictureFileName('x', 'y', 'image/gif'), 'x.png')
  assert.equal(keyHint(' sk-abc-1234 '), '1234')
  assert.equal(keyHint(null), '')
})
