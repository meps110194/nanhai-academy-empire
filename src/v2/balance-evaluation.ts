type SeedableResourceNode={amount:number;maxAmount:number}
type SeedableGame={nodes:SeedableResourceNode[]}

export function mulberry32(seed:number){
  let state=seed>>>0
  return()=>{
    state=(state+0x6d2b79f5)|0
    let value=Math.imul(state^state>>>15,1|state)
    value^=value+Math.imul(value^value>>>7,61|value)
    return((value^value>>>14)>>>0)/4294967296
  }
}

export function applyResourceSeed(game:SeedableGame,seed:number){
  const random=mulberry32(seed)
  for(const node of game.nodes){
    // Seeded evaluation varies available node stock by ±8%; it does not alter
    // game rules, AI decisions, resource rates, map geometry or faction values.
    const factor=.92+random()*.16
    node.amount=Math.max(0,Math.round(node.amount*factor))
    node.maxAmount=Math.max(node.amount,Math.round(node.maxAmount*factor))
  }
}

export function hashSeed(text:string){
  let hash=0x811c9dc5
  for(const character of text){hash^=character.charCodeAt(0);hash=Math.imul(hash,0x01000193)}
  return hash>>>0
}

export function bootstrapMeanInterval(values:readonly number[],seed:number,iterations=10_000):[number,number]{
  if(!values.length||values.some(value=>!Number.isFinite(value))||!Number.isInteger(iterations)||iterations<100)throw new Error('bootstrap requires finite samples and at least 100 iterations')
  const random=mulberry32(seed),means=new Array<number>(iterations)
  for(let sample=0;sample<iterations;sample++){
    let total=0
    for(let index=0;index<values.length;index++)total+=values[Math.floor(random()*values.length)]
    means[sample]=total/values.length
  }
  means.sort((left,right)=>left-right)
  return[means[Math.floor(iterations*.025)],means[Math.floor(iterations*.975)]]
}
