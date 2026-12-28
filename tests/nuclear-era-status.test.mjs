import test from 'node:test'
import assert from 'node:assert/strict'
import { nuclearEraStatus } from '../src/v2/nuclear-era-status.ts'

const eras = ['拓荒時代', '工業時代', '現代時代', '新能源時代', '核能時代']

test('核能房規關閉時明確說明本局上限及重新開局位置', () => {
  const status = nuclearEraStatus({ enabled: false, era: 3, pendingTarget: null, pendingRemaining: null, blocker: '', eras })
  assert.equal(status.state, 'disabled')
  assert.match(status.details, /只開放前四個時代/)
  assert.match(status.details, /重新開始/)
})

test('核能房規開啟但仍在前置時代時，指引逐級升級並提早顯示門檻', () => {
  const status = nuclearEraStatus({ enabled: true, era: 2, pendingTarget: null, pendingRemaining: null, blocker: '', eras, nextEraRequirement: '720 食物 · 260 石材 · 480 金屬 · 420 能源；能源可採集燃料或由風力發電站生產' })
  assert.equal(status.state, 'prerequisite')
  assert.match(status.details, /逐級完成前三次時代升級/)
  assert.match(status.details, /420 能源/)
  assert.match(status.details, /採集燃料或由風力發電站生產/)
})

test('新能源時代會把實際核能升級阻擋原因傳給 HUD 與時代頁', () => {
  const blocker = '資源不足：能源需 420（目前 105）。'
  const status = nuclearEraStatus({ enabled: true, era: 3, pendingTarget: null, pendingRemaining: null, blocker, eras })
  assert.equal(status.state, 'blocked')
  assert.match(status.details, /能源需 420/)
})

test('條件滿足與升級中分別顯示可開始和剩餘時間', () => {
  const ready = nuclearEraStatus({ enabled: true, era: 3, pendingTarget: null, pendingRemaining: null, blocker: '', eras })
  const upgrading = nuclearEraStatus({ enabled: true, era: 3, pendingTarget: 4, pendingRemaining: 17.2, blocker: '', eras })
  assert.equal(ready.state, 'ready')
  assert.match(ready.details, /可開始/)
  assert.equal(upgrading.state, 'upgrading')
  assert.match(upgrading.label, /18 秒/)
  assert.match(upgrading.details, /核能時代/)
})

test('已進入第五時代時顯示完成狀態', () => {
  const status = nuclearEraStatus({ enabled: true, era: 4, pendingTarget: null, pendingRemaining: null, blocker: '', eras })
  assert.equal(status.state, 'unlocked')
  assert.equal(status.label, '核能時代已解鎖')
})
