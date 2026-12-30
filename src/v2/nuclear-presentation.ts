import { NUCLEAR_LETHAL_RADIUS, NUCLEAR_QUAKE_DURATION_SECONDS, type BuildingState, type Effect, type FalloutZone, type NuclearShockZone, type Team } from './sim.ts'

export function nuclearBlastPresentationStart(previousStart:number|undefined,previousRemaining:number|undefined,remaining:number,time:number,duration:number){
  if(previousStart===undefined||previousRemaining!==undefined&&remaining>previousRemaining+1e-4)return time-Math.max(0,duration-remaining)
  return undefined
}

export function nuclearShockStartedAt(zones:readonly NuclearShockZone[],simulationTime:number){
  if(!zones.length)return undefined
  return Math.max(...zones.map(zone=>simulationTime-(zone.duration-zone.remaining)))
}

export function nuclearShockOffset(age:number|readonly number[]|undefined,reducedMotion=false){
  const ages:readonly number[]=age===undefined?[]:typeof age==='number'?[age]:age
  if(reducedMotion||ages.length===0)return{x:0,y:0}
  let x=0,y=0
  for(const pulseAge of ages){
    if(pulseAge<0||pulseAge>NUCLEAR_QUAKE_DURATION_SECONDS)continue
    const progress=pulseAge/NUCLEAR_QUAKE_DURATION_SECONDS,primary=Math.exp(-pulseAge*.92),aftershock=.58*Math.exp(-Math.pow((pulseAge-2.7)/.94,2)),lateAftershock=.3*Math.exp(-Math.pow((pulseAge-5.3)/1.12,2)),rumble=.42*(1-progress*.2)+.22*Math.exp(-pulseAge/8)
    // Keep a low, readable rumble through the full eight-second window. The
    // former pair of exponential pulses had fallen below a visible shake by
    // the middle of the window, even though the synchronized event remained
    // active; this tail and later aftershock make the duration match the spec.
    const strength=10*(primary+aftershock+lateAftershock+rumble)*Math.pow(1-progress,.2)
    x+=Math.sin(pulseAge*15+1.1)*strength
    y+=Math.sin(pulseAge*19+2.3)*strength*.66
  }
  const length=Math.hypot(x,y),scale=length>16?16/length:1
  return{x:x*scale,y:y*scale}
}

export function shouldOverlayNuclearEffectThroughFog(effect:Pick<Effect,'type'|'size'|'nuclearTeam'>,team:Team,areAllied:boolean){
  return areAllied&&effect.nuclearTeam!==undefined&&((effect.type==='blast'&&effect.size>=450)||(effect.type==='dust'&&effect.size>=300))
}

export function nuclearBlastDestroyedMemory(building:Pick<BuildingState,'x'|'y'>,isAlive:boolean,shockZones:readonly NuclearShockZone[],falloutZones:readonly FalloutZone[]){
  if(isAlive)return false
  const radiusSq=NUCLEAR_LETHAL_RADIUS*NUCLEAR_LETHAL_RADIUS
  return [...shockZones,...falloutZones].some(zone=>{const dx=building.x-zone.x,dy=building.y-zone.y;return dx*dx+dy*dy<=radiusSq})
}
