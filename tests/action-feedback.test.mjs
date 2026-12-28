import test from 'node:test'
import assert from 'node:assert/strict'
import { actionLabel, actionSuccessMessage } from '../src/v2/action-feedback.ts'

test('時代升級回覆明確表示研究會並行', () => {
  assert.equal(actionLabel({ kind: 'advance' }), '時代升級')
  assert.equal(actionSuccessMessage({ kind: 'advance' }), '時代升級已開始，研究會繼續進行')
})

test('單位、科技與建築操作回覆仍使用遊戲內名稱', () => {
  assert.equal(actionSuccessMessage({ kind: 'train', unit: 'infantry' }), '步兵已加入訓練佇列')
  assert.equal(actionSuccessMessage({ kind: 'research', tech: 'renewables' }), '已開始研發：再生能源')
  assert.equal(actionSuccessMessage({ kind: 'build', building: 'mech-yard' }), '已開始建造：機甲工坊')
})

test('停戰操作與指令模式保留清楚回覆', () => {
  assert.equal(actionSuccessMessage({ kind: 'shelter', enter: true }), '人員已進入防空洞')
  assert.equal(actionLabel({ kind: 'command', mode: 'demolish' }), '拆除己方建築')
  assert.equal(actionSuccessMessage({ kind: 'command', mode: 'attack-move' }), '已下達：攻擊模式')
})
