export type AiDifficulty = 'easy' | 'standard' | 'hard'
export type AiMapId = 'strait' | 'lowland' | 'isles'

export const AI_NUCLEAR_B2_FLEET_TARGET = 2
export const NUCLEAR_DEFENSE_RESERVATION_SECONDS = 10

export function aiShouldAssault(era:number,time:number,difficulty:AiDifficulty,mapId:AiMapId){
  // Isles need a longer transport staging window; other maps retain the
  // established conventional assault schedule.
  const assaultTimes:Record<AiDifficulty,number>=mapId==='isles'?{easy:1200,standard:840,hard:780}:{easy:1200,standard:720,hard:480}
  return era>=1&&time>assaultTimes[difficulty]
}

export function aiShouldNavalSortie(era:number,time:number,difficulty:AiDifficulty){
  return era>=1&&time>(difficulty==='easy'?660:difficulty==='hard'?240:360)
}

export function aiShouldAirSortie(era:number,time:number,difficulty:AiDifficulty){
  return era>=3&&time>(difficulty==='easy'?900:difficulty==='hard'?360:540)
}

export function aiShouldLandOnIsles(mapId:AiMapId,era:number,time:number,difficulty:AiDifficulty,nuclearEraEnabled:boolean){
  return mapId==='isles'&&era>=1&&time>(difficulty==='easy'?720:difficulty==='hard'?180:nuclearEraEnabled?300:200)
}
