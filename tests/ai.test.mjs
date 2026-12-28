import test from 'node:test'
import assert from 'node:assert/strict'
import { aiShouldAssault, aiShouldNavalSortie, aiShouldAirSortie, aiShouldLandOnIsles } from '../src/v2/ai.ts'

test('AI conventional assault timing preserves map and difficulty gates', () => {
  assert.equal(aiShouldAssault(0, 2000, 'hard', 'strait'), false, 'AI cannot assault before the industrial era')
  assert.equal(aiShouldAssault(1, 480, 'hard', 'strait'), false, 'mainland assault gate is strict')
  assert.equal(aiShouldAssault(1, 481, 'hard', 'strait'), true)
  assert.equal(aiShouldAssault(1, 780, 'hard', 'isles'), false, 'isles retain the longer transport staging gate')
  assert.equal(aiShouldAssault(1, 781, 'hard', 'isles'), true)
  assert.equal(aiShouldAssault(1, 1201, 'easy', 'strait'), true)
})

test('AI naval, air and island sortie schedules preserve era prerequisites', () => {
  assert.equal(aiShouldNavalSortie(0, 1000, 'standard'), false)
  assert.equal(aiShouldNavalSortie(1, 361, 'standard'), true)
  assert.equal(aiShouldAirSortie(2, 1000, 'hard'), false)
  assert.equal(aiShouldAirSortie(3, 361, 'hard'), true)
  assert.equal(aiShouldLandOnIsles('strait', 4, 1000, 'hard', true), false)
  assert.equal(aiShouldLandOnIsles('isles', 1, 300, 'standard', true), false)
  assert.equal(aiShouldLandOnIsles('isles', 1, 301, 'standard', true), true)
  assert.equal(aiShouldLandOnIsles('isles', 1, 200, 'standard', false), false)
  assert.equal(aiShouldLandOnIsles('isles', 1, 201, 'standard', false), true)
})
