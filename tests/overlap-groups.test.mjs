import test from 'node:test'
import assert from 'node:assert/strict'
import { connectedCircleGroups } from '../src/v2/overlap-groups.ts'

test('重疊或相切核災圓形成單一連通焦土群',()=>{
  const zones=[{x:0,y:0,radius:100},{x:180,y:0,radius:100},{x:360,y:0,radius:100}]
  assert.deepEqual(connectedCircleGroups(zones),[[0,1,2]],'鏈式相交也必須合成同一視覺場')
})

test('相離焦土區保持獨立群組，交錯輸入索引仍各只出現一次',()=>{
  const zones=[{x:0,y:0,radius:40},{x:500,y:0,radius:40},{x:45,y:0,radius:10},{x:1000,y:0,radius:100}]
  const groups=connectedCircleGroups(zones)
  assert.deepEqual(groups,[[0,2],[1],[3]])
  assert.deepEqual(groups.flat().sort((a,b)=>a-b),[0,1,2,3])
})

test('沒有核災區時回傳空群組',()=>{
  assert.deepEqual(connectedCircleGroups([]),[])
})
