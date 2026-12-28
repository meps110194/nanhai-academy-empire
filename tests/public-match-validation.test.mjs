import test from 'node:test'
import assert from 'node:assert/strict'
import { expectedPublicMatchAlliances, validatePublicMatchOutcome } from '../server/signal-worker/src/public-match-validation.mjs'

test('公開戰績接受有合法勝方、隊伍與時長的結果並正規化秒數', () => {
  assert.deepEqual(validatePublicMatchOutcome({ draw: false, winnerTeam: 1, alliances: [0, 1, 1, 0], durationSeconds: 80.9 }, 4, '2v2'), {
    ok: true,
    draw: false,
    winnerTeam: 1,
    alliances: [0, 1, 1, 0],
    durationSeconds: 80
  })
})

test('公開戰績和局不可同時指定勝方，非和局必須指定合法席位', () => {
  assert.equal(validatePublicMatchOutcome({ draw: true, winnerTeam: null, alliances: [0, 1], durationSeconds: 30 }, 2).ok, true)
  assert.match(validatePublicMatchOutcome({ draw: true, winnerTeam: 0, alliances: [0, 1], durationSeconds: 30 }, 2).message, /不可指定勝方/)
  for (const winnerTeam of [null, -1, 2, 1.5]) {
    assert.match(validatePublicMatchOutcome({ draw: false, winnerTeam, alliances: [0, 1], durationSeconds: 30 }, 2).message, /勝方席位無效/)
  }
})

test('公開戰績拒絕缺漏、越界或非整數聯盟席位', () => {
  for (const alliances of [undefined, [0], [0, 2], [0, 1.5]]) {
    assert.match(validatePublicMatchOutcome({ draw: false, winnerTeam: 0, alliances, durationSeconds: 30 }, 2).message, /隊伍資料無效/)
  }
})

test('公開戰績聯盟必須與房間模式及席位容量完全一致', () => {
  assert.deepEqual(expectedPublicMatchAlliances('2v2', 4), [0, 1, 1, 0])
  assert.deepEqual(expectedPublicMatchAlliances('3v3', 6), [0, 0, 0, 1, 1, 1])
  assert.deepEqual(expectedPublicMatchAlliances('4v4', 8), [0, 0, 0, 0, 1, 1, 1, 1])
  assert.equal(expectedPublicMatchAlliances('2v2', 2), null)
  assert.match(validatePublicMatchOutcome({ draw: false, winnerTeam: 0, alliances: [0, 1, 2, 3], durationSeconds: 30 }, 4, '2v2').message, /與房間設定不符/)
})

test('公開戰績拒絕負數、超長或非有限比賽時間', () => {
  for (const durationSeconds of [-1, 86401, Infinity, NaN]) {
    assert.match(validatePublicMatchOutcome({ draw: false, winnerTeam: 0, alliances: [0, 1], durationSeconds }, 2).message, /時間資料無效/)
  }
})
