import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraMovementIntent, pinchState, pinchUpdate, screenPoint, screenToWorldPoint, touchExceededTapThreshold, touchPanDelta } from '../src/v2/input.ts'

test('雙指手勢以兩指距離及中點建立狀態', () => {
  const state = pinchState(screenPoint(10, 20), screenPoint(40, 60))
  assert.equal(state.distance, 50)
  assert.deepEqual(state.midpoint, { x: 25, y: 40 })
})

test('雙指手勢回報縮放比例與中點拖移量', () => {
  const previous = pinchState(screenPoint(0, 0), screenPoint(20, 0))
  const next = pinchState(screenPoint(5, 10), screenPoint(45, 10))
  assert.deepEqual(pinchUpdate(previous, next), { zoomRatio: 2, pan: { x: 15, y: 10 } })
})

test('觸控拖移超過 16px 才不再視為點擊，平移方向沿用畫面座標差', () => {
  assert.equal(touchExceededTapThreshold(screenPoint(0, 0), screenPoint(16, 0)), false)
  assert.equal(touchExceededTapThreshold(screenPoint(0, 0), screenPoint(17, 0)), true)
  assert.deepEqual(touchPanDelta(screenPoint(24, 31), screenPoint(19, 39)), { x: 5, y: -8 })
})

test('鏡頭意圖合併快捷鍵、方向鍵與指標邊緣捲動', () => {
  assert.deepEqual(cameraMovementIntent({
    keys: new Set(['l', 'arrowup']), preset: 'ijkl', pointerOnWorld: false,
    pointer: screenPoint(200, 200), width: 400, height: 400
  }), { x: 1, y: -1 })
  assert.deepEqual(cameraMovementIntent({
    keys: new Set(['q']), preset: 'wasd', pointerOnWorld: true,
    pointer: screenPoint(0, 400), width: 400, height: 400
  }), { x: -2, y: 1 })
})

test('核爆鏡頭震動不會讓畫面點擊落到偏移後的地圖座標', () => {
  const camera = { x: 320, y: 180, zoom: 1.25 }
  const world = { x: 810, y: 520 }
  const shake = { x: 13, y: -9 }
  const screen = { x: (world.x - camera.x) * camera.zoom + shake.x, y: (world.y - camera.y) * camera.zoom + shake.y }
  assert.deepEqual(screenToWorldPoint(screen, camera, shake), world)
})
