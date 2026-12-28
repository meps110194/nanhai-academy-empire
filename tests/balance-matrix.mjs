import { RTSGame } from '../src/v2/sim.ts'
import { applyResourceSeed, bootstrapMeanInterval, hashSeed } from '../src/v2/balance-evaluation.ts'

const factions = ['jianguo', 'guoyu', 'shiyou']
const factionNames = { jianguo: '健國中學', guoyu: '國語時小', shiyou: '國語實幼' }
const maps = ['strait', 'lowland', 'isles']
const mapNames = { strait: '海峽', lowland: '大陸', isles: '四島群島' }
const args = new Map(process.argv.slice(2).filter(value => value.startsWith('--')).map(value => {
  const [key, ...parts] = value.slice(2).split('=')
  return [key, parts.join('=') || 'true']
}))
const replicateCount = Number(args.get('replicates') ?? process.env.BALANCE_REPLICATES ?? 10)
const baseSeed = Number(args.get('seed') ?? process.env.BALANCE_SEED ?? 202701)
if (!Number.isInteger(replicateCount) || replicateCount < 2 || replicateCount > 100) throw new Error('replicates 必須是 2–100 的整數')
if (!Number.isSafeInteger(baseSeed) || baseSeed < 1 || baseSeed + (replicateCount - 1) * 7_919 > 0xffff_ffff) throw new Error('seed 序列必須是互異的 32 位正整數')

const results = []
for (let replicate = 0; replicate < replicateCount; replicate++) {
  const seed = baseSeed + replicate * 7_919
  if (!Number.isSafeInteger(seed)) throw new Error('seed 序列超出安全整數範圍')
  for (const map of maps) {
    for (let left = 0; left < factions.length; left++) {
      for (let right = left + 1; right < factions.length; right++) {
        for (const swap of [false, true]) {
          const first = factions[swap ? right : left]
          const second = factions[swap ? left : right]
          const game = new RTSGame(first, second, true, 2, [0, 1], [0, 1], map)
          applyResourceSeed(game, seed)
          for (let step = 0; step < 18_000 && game.winner === null && !game.draw; step++) game.update(.1)
          const winner = game.draw ? null : game.winner === null ? null : game.factions[game.winner]
          results.push({ seed, map, first, second, winner, draw: game.draw, minutes: Math.round(game.time / 60 * 100) / 100 })
        }
      }
    }
  }
}

const perSeedRates = Object.fromEntries(factions.map(faction => [faction, []]))
const wins = Object.fromEntries(factions.map(faction => [faction, 0]))
const appearances = Object.fromEntries(factions.map(faction => [faction, 0]))
for (let replicate = 0; replicate < replicateCount; replicate++) {
  const seed = baseSeed + replicate * 7_919
  const seedResults = results.filter(result => result.seed === seed)
  for (const faction of factions) {
    const played = seedResults.filter(result => result.first === faction || result.second === faction)
    const victories = played.filter(result => result.winner === faction).length
    perSeedRates[faction].push(victories / played.length)
    wins[faction] += victories
    appearances[faction] += played.length
  }
}

console.log(`AI 勢力多種子矩陣：${results.length} 場，${replicateCount} 個不同資源庫存種子，每種子 18 組地圖／勢力／席位場景`)
console.log('每個地圖資源節點庫存以獨立確定性 PRNG 在 ±8% 內變動；勝率區間以種子為群組做 10,000 次 bootstrap。')
console.log('| 勢力 | 勝場／出賽 | 樣本勝率 | 95% CI（種子群組） |')
console.log('|---|---:|---:|---:|')
for (const faction of factions) {
  const [low, high] = bootstrapMeanInterval(perSeedRates[faction], hashSeed(`${baseSeed}:${faction}`))
  const rate = wins[faction] / appearances[faction]
  console.log(`| ${factionNames[faction]} | ${wins[faction]}/${appearances[faction]} | ${Math.round(rate * 100)}% | ${Math.round(low * 100)}–${Math.round(high * 100)}% |`)
}
console.log(`未決／平局：${results.filter(result => result.winner === null).length}`)
console.log(`終局時間範圍：${Math.min(...results.map(result => result.minutes))}–${Math.max(...results.map(result => result.minutes))} 分鐘`)
console.log('seed,地圖,先手勢力,後手勢力,勝者,終局分鐘')
for (const result of results) console.log(`${result.seed},${mapNames[result.map]},${factionNames[result.first]},${factionNames[result.second]},${result.winner ? factionNames[result.winner] : result.draw ? '平局' : '未決'},${result.minutes}`)

if (results.some(result => result.winner === null && !result.draw)) process.exitCode = 1
