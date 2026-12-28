import test from 'node:test'
import assert from 'node:assert/strict'
import { selectionBarMarkup } from '../src/v2/hud.ts'

test('選取卡片至少顯示血量，並可加上訓練進度', () => {
  const markup = selectionBarMarkup({ healthPercent: 62.5, trainingPercent: 40, demolitionPercent: null, b2CountdownPercent: null })
  assert.match(markup, /class="health-track"/)
  assert.match(markup, /width:62\.5%/)
  assert.match(markup, /class="train-track"/)
  assert.match(markup, /width:40%/)
})

test('拆除與 B-2 倒數進度提供可讀的 progressbar 名稱和百分比', () => {
  const markup = selectionBarMarkup({ healthPercent: 100, trainingPercent: null, demolitionPercent: 27.9, b2CountdownPercent: 75 })
  assert.match(markup, /aria-label="拆除工作進度"/)
  assert.match(markup, /aria-valuenow="27"/)
  assert.match(markup, /aria-label="B-2 投彈倒數進度"/)
  assert.match(markup, /aria-valuenow="75"/)
})

test('沒有額外任務時不產生空的訓練或戰鬥進度條', () => {
  const markup = selectionBarMarkup({ healthPercent: -10, trainingPercent: null, demolitionPercent: null, b2CountdownPercent: null })
  assert.match(markup, /width:0%/)
  assert.doesNotMatch(markup, /train-track|demolish-track|b2-mission-track/)
})
