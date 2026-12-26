import test from 'node:test'
import assert from 'node:assert/strict'
import { RTSGame } from '../src/v2/sim.ts'

const makeGame = () => new RTSGame('jianguo', 'guoyu', false, 2, [], [0, 1], 'lowland', 'standard')
const step = (game, seconds) => { for (let tick = 0; tick < seconds * 20; tick++) game.update(.05) }

test('點敵方機場廢墟圖中央會選到散落材料', () => {
  const game = makeGame()
  const airfield = game.spawnBuilding(1, 'airfield', 1050, 700, true)
  game.damage(airfield, 10000, 'cannon', 0)
  game.update(.05)
  const salvage = game.nodes.filter(node => node.ruinId === airfield.id)
  const worker = game.spawnUnit(0, 'worker', 1050, 700)
  assert.ok(salvage.length > 0)
  assert.equal(game.command(airfield.x, airfield.y, 0, [worker.id]), true)
  assert.ok(salvage.some(node => node.id === worker.harvestId), '點圖中央應命中離散於廢墟美術範圍內的回收節點')
})

test('工人會清完目前廢墟並接續回收附近的下一處廢墟', () => {
  const game = makeGame()
  const first = game.spawnBuilding(1, 'airfield', 1050, 700, true)
  const second = game.spawnBuilding(1, 'barracks', 1290, 700, true)
  game.damage(first, 10000, 'cannon', 0)
  game.damage(second, 10000, 'cannon', 0)
  game.update(.05)
  const secondSalvage = game.nodes.filter(node => node.ruinId === second.id)
  for (const node of game.nodes.filter(node => node.ruinId === first.id || node.ruinId === second.id)) node.amount = 1
  const worker = game.spawnUnit(0, 'worker', first.x, first.y)
  game.spawnBuilding(0, 'outpost', 900, 700, true)
  assert.ok(secondSalvage.length > 0)
  assert.equal(game.command(first.x, first.y, 0, [worker.id]), true)
  step(game, 100)
  assert.equal(game.nodes.some(node => node.ruinId === second.id && node.amount > 0), false, '清完第一處後應自動走到附近第二處並取回材料')
})
