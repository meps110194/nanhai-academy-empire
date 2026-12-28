import test from 'node:test'
import assert from 'node:assert/strict'
import { tutorialStepComplete } from '../src/v2/tutorial.ts'

const gameWith = units => ({ units, selected: new Set(), nodes: [], buildings: [], didWin: () => false })
const infantry = (id, attackMove = false) => ({ id, team: 0, type: 'infantry', attackMove })

test('第一支小隊必須有三名步兵實際出兵才完成訓兵教學', () => {
  assert.equal(tutorialStepComplete(gameWith([infantry(1), infantry(2)]), 3, 0), false)
  assert.equal(tutorialStepComplete(gameWith([infantry(1), infantry(2), infantry(3)]), 3, 0), true)
  assert.equal(tutorialStepComplete(gameWith([infantry(1), infantry(2), infantry(3), infantry(4)]), 3, 1), true)
})

test('攻擊移動教學要求整支三人步兵小隊接到命令', () => {
  assert.equal(tutorialStepComplete(gameWith([infantry(1, true), infantry(2, true), infantry(3)]), 4, 0), false)
  assert.equal(tutorialStepComplete(gameWith([infantry(1, true), infantry(2, true), infantry(3, true)]), 4, 0), true)
})
