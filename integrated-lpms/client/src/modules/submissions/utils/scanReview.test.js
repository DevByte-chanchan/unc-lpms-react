import test from 'node:test'
import assert from 'node:assert/strict'
import { mergedAt, splitAt } from './scanReview.js'

test('two outcomes read as one row are found and split', () => {
  const text = 'CO2: Implement generic programming and lambda expressions. Design software using design patterns.'
  const at = mergedAt(text)
  assert.ok(at > 0)
  assert.deepEqual(splitAt(text, at), ['CO2: Implement generic programming and lambda expressions.', 'Design software using design patterns.'])
})

test('a second CO number inside the text is a split point', () => {
  const text = 'CO1: Apply principles CO2: Validate behavior using unit tests'
  assert.equal(splitAt(text, mergedAt(text))[1], 'CO2: Validate behavior using unit tests')
})

test('one outcome is left alone', () => {
  assert.equal(mergedAt('CO1: Apply object-oriented principles to design software.'), -1)
  assert.equal(mergedAt('CO1: Apply e.g. SOLID. Then test.'), -1)
})
