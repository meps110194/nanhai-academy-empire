import test from 'node:test'
import assert from 'node:assert/strict'
import { applyResourceSeed, bootstrapMeanInterval, hashSeed } from '../src/v2/balance-evaluation.ts'

test('平衡資源種子可重現，且只把資源庫存改在預定 ±8% 範圍',()=>{
  const makeGame=()=>({nodes:Array.from({length:24},(_,index)=>({amount:1000+index,maxAmount:1500+index}))})
  const first=makeGame(),repeat=makeGame()
  applyResourceSeed(first,202701)
  applyResourceSeed(repeat,202701)
  assert.deepEqual(repeat,first,'相同 seed 必須得到相同資源情境')
  for(let index=0;index<first.nodes.length;index++){
    const original=1000+index,node=first.nodes[index]
    assert.ok(node.amount>=Math.round(original*.92)&&node.amount<=Math.round(original*1.08),`node ${index} amount must stay within ±8%`)
    assert.ok(node.maxAmount>=node.amount,'regrowth stock must not be lower than seeded current stock')
  }
  assert.notDeepEqual(first,makeGame(),'seeded scenario must actually differ from the unseeded baseline')
})

test('種子群組 bootstrap 信賴區間可重現並涵蓋中心值',()=>{
  const values=[.25,.5,.5,.75,.25,.75,.5,.5,.75,.25]
  const first=bootstrapMeanInterval(values,hashSeed('base:faction'),2000)
  assert.deepEqual(bootstrapMeanInterval(values,hashSeed('base:faction'),2000),first)
  assert.ok(first[0]<=.5&&first[1]>=.5,`interval should cover the sample centre: ${first}`)
  assert.ok(first[0]>=0&&first[1]<=1)
})
