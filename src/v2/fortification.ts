export interface FortificationSegment {
  id: number
  team: number
  type: string
  x: number
  y: number
}

/** Computes the shared preview and placement segment count for a wall line. */
export function calculateWallLineSegments(length: number, radius: number) {
  const spacing = radius * 2 + 10
  const steps = length < 1 ? 0 : Math.ceil(length / spacing)
  return { spacing, steps, segments: steps === 0 ? 1 : steps + 1 }
}

/** Selects only same-team wall and gate segments one direct step away. */
export function findFortificationDirectNeighbors<T extends FortificationSegment>(
  buildings: readonly T[],
  building: T,
  radiusFor: (type: string) => number,
): T[] {
  if (building.type !== 'wall' && building.type !== 'gate') return []
  return buildings
    .filter(other => other.id !== building.id
      && other.team === building.team
      && (other.type === 'wall' || other.type === 'gate')
      && Math.hypot(other.x - building.x, other.y - building.y)
        <= Math.max(radiusFor(building.type), radiusFor(other.type)) * 2 + 18)
    .sort((a, b) => a.id - b.id)
}

/** Shared wall and gate axes used by both rendering and collision. */
export function calculateFortificationAxes(
  building: { x: number; y: number },
  neighbors: Array<{ id: number; x: number; y: number }>,
): { dominant: number; connections: number[] } {
  const axis = neighbors.reduce((sum, other) => {
    const angle = Math.atan2(other.y - building.y, other.x - building.x)
    return { x: sum.x + Math.cos(2 * angle), y: sum.y + Math.sin(2 * angle) }
  }, { x: 0, y: 0 })
  const nearest = [...neighbors].sort((a, b) => a.id - b.id)[0]
  const fallback = nearest ? Math.atan2(nearest.y - building.y, nearest.x - building.x) : 0
  const dominant = Math.hypot(axis.x, axis.y) > .01 ? Math.atan2(axis.y, axis.x) / 2 : fallback
  const connections: number[] = []
  for (const neighbor of neighbors) {
    const direction = Math.atan2(neighbor.y - building.y, neighbor.x - building.x)
    const candidate = ((direction % Math.PI) + Math.PI) % Math.PI
    if (!connections.some(existing => Math.abs(Math.sin(candidate - existing)) < .22)) connections.push(candidate)
  }
  return { dominant, connections }
}
