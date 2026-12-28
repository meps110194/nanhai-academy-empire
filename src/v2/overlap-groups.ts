export type CircleZone={x:number;y:number;radius:number}

/** Return connected components of intersecting/touching circle footprints. */
export function connectedCircleGroups(zones:ReadonlyArray<CircleZone>):number[][]{
  if(!zones.length)return[]
  const maxRadius=Math.max(1,...zones.map(zone=>zone.radius)),cellSize=maxRadius*2,parent=zones.map((_,index)=>index),rank=zones.map(()=>0),cells=new Map<string,number[]>()
  const root=(index:number):number=>{if(parent[index]!==index)parent[index]=root(parent[index]);return parent[index]}
  const join=(a:number,b:number)=>{
    let first=root(a),second=root(b)
    if(first===second)return
    if(rank[first]<rank[second])[first,second]=[second,first]
    parent[second]=first
    if(rank[first]===rank[second])rank[first]++
  }
  for(let index=0;index<zones.length;index++){
    const zone=zones[index],cellX=Math.floor(zone.x/cellSize),cellY=Math.floor(zone.y/cellSize)
    for(let y=cellY-1;y<=cellY+1;y++)for(let x=cellX-1;x<=cellX+1;x++)for(const otherIndex of cells.get(`${x}:${y}`)??[]){
      const other=zones[otherIndex]
      if(Math.hypot(zone.x-other.x,zone.y-other.y)<=zone.radius+other.radius)join(index,otherIndex)
    }
    const key=`${cellX}:${cellY}`,bucket=cells.get(key)??[]
    bucket.push(index)
    cells.set(key,bucket)
  }
  const grouped=new Map<number,number[]>()
  for(let index=0;index<zones.length;index++){
    const key=root(index),group=grouped.get(key)??[]
    group.push(index)
    grouped.set(key,group)
  }
  return[...grouped.values()]
}
