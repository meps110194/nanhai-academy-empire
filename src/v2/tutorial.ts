import type { RTSGame, Team } from './sim.ts'

/** Check that the player performed the action named by the current tutorial step. */
export function tutorialStepComplete(game: RTSGame, step: number, initialInfantry: number, team: Team = 0): boolean {
  const workers = game.units.filter(unit => unit.team === team && unit.type === 'worker')
  if (step === 0) return workers.some(worker => game.selected.has(worker.id))
  if (step === 1) return workers.some(worker => {
    if (worker.harvestId === null) return false
    const node = game.nodes.find(item => item.id === worker.harvestId)
    return node?.type === 'food' || node?.type === 'wood'
  })
  if (step === 2) return game.buildings.some(building => building.team === team && building.type === 'house' && building.progress > 0)
  if (step === 3) {
    const infantryCount = game.units.filter(unit => unit.team === team && unit.type === 'infantry').length
    const queuedInfantry = game.buildings.filter(building => building.team === team).reduce((count, building) => count + building.queue.filter(item => item.type === 'infantry').length, 0)
    return infantryCount + queuedInfantry > initialInfantry
  }
  if (step === 4) return game.units.filter(unit => unit.team === team && unit.type === 'infantry' && unit.attackMove).length >= 3
  if (step === 5) return game.didWin(team)
  // Steps 6–10 are short reference lessons shown after the player wins the
  // hands-on practice; they require reading, not another in-game command.
  if (step >= 6 && step <= 10) return true
  return false
}
