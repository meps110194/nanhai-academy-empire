/** Deterministic primitives for a P2P host handoff. The network and simulation
 * callers remain responsible for checkpoint validation and accepting the new
 * leader epoch only after the checkpoint has restored successfully. */

export type HandoffSeat = {
  team: number
  peerId: string
  connected: boolean
  human: boolean
}

export type HandoffRosterEntry<Faction extends string = string> = {
  team: number
  peerId: string
  faction: Faction
  nickname: string
}

export type HandoffMatchRecordConsent = {
  hostTeam: number
  host: boolean
  guests: Array<[number, boolean]>
}

export type HandoffCheckpoint = {
  version: number
  hash: string
  state: { tick: number }
}

export type HostHandoffOffer = {
  version: 1
  previousHostTeam: number
  nextHostTeam: number
  leaderEpoch: number
  roundId: number
  tick: number
  checkpoint: HandoffCheckpoint
}

export type HostHandoffPosition = {
  hostTeam: number
  leaderEpoch: number
  roundId: number
  tick: number
}

const peerIdPattern = /^p[1-7]$/

/** Parse a complete guest roster before it can become the new host topology. */
export function validateHandoffRoster<Faction extends string>(value: unknown, playerCount: number, factions: readonly Faction[]): HandoffRosterEntry<Faction>[] | null {
  if (!Array.isArray(value) || !Number.isInteger(playerCount) || playerCount < 2 || playerCount > 8 || value.length < 1 || value.length > 7) return null
  const teams = new Set<number>()
  const peers = new Set<string>()
  const roster: HandoffRosterEntry<Faction>[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return null
    const seat = entry as Partial<HandoffRosterEntry<Faction>>
    if (typeof seat.team !== 'number' || !Number.isInteger(seat.team) || seat.team < 1 || seat.team >= playerCount) return null
    const team = seat.team
    if (typeof seat.peerId !== 'string' || !peerIdPattern.test(seat.peerId) || seat.peerId !== `p${team}`) return null
    if (typeof seat.faction !== 'string') return null
    const faction = factions.find(candidate => candidate === seat.faction)
    if (faction === undefined) return null
    if (typeof seat.nickname !== 'string' || seat.nickname.length > 16) return null
    if (teams.has(team) || peers.has(seat.peerId)) return null
    teams.add(team)
    peers.add(seat.peerId)
    roster.push({ team, peerId: seat.peerId, faction, nickname: seat.nickname })
  }
  return roster
}

/** Every guest named by signaling must exist in the complete checkpoint roster. */
export function handoffGuestsMatchRoster(roster: readonly HandoffRosterEntry[], promotedPeerId: string, guests: readonly string[]): boolean {
  if (!peerIdPattern.test(promotedPeerId) || !roster.some(seat => seat.peerId === promotedPeerId) || !Array.isArray(guests)) return false
  const expected = new Set(roster.filter(seat => seat.peerId !== promotedPeerId).map(seat => seat.peerId))
  const actual = new Set<string>()
  for (const peerId of guests) {
    if (typeof peerId !== 'string' || !peerIdPattern.test(peerId) || peerId === promotedPeerId || actual.has(peerId)) return false
    actual.add(peerId)
  }
  return actual.size === expected.size && [...actual].every(peerId => expected.has(peerId))
}

/** Validate per-seat public-match consent without accepting duplicate seats. */
export function validateHandoffMatchRecordConsent(value: unknown, playerCount: number): { ok: true; consent: HandoffMatchRecordConsent | null } | { ok: false } {
  if (value === null || value === undefined) return { ok: true, consent: null }
  if (!value || typeof value !== 'object' || !Number.isInteger(playerCount) || playerCount < 2 || playerCount > 8) return { ok: false }
  const input = value as Partial<HandoffMatchRecordConsent>
  if (typeof input.hostTeam !== 'number' || !Number.isInteger(input.hostTeam) || input.hostTeam < 0 || input.hostTeam >= playerCount || typeof input.host !== 'boolean' || !Array.isArray(input.guests) || input.guests.length >= playerCount) return { ok: false }
  const seen = new Set<number>()
  const guests: Array<[number, boolean]> = []
  for (const entry of input.guests) {
    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'number' || !Number.isInteger(entry[0]) || entry[0] < 0 || entry[0] >= playerCount || entry[0] === input.hostTeam || typeof entry[1] !== 'boolean' || seen.has(entry[0])) return { ok: false }
    seen.add(entry[0])
    guests.push([entry[0], entry[1]])
  }
  return { ok: true, consent: { hostTeam: input.hostTeam, host: input.host, guests } }
}

/** Select the lowest connected human seat, independent of packet order. */
export function chooseHandoffSuccessor(seats: HandoffSeat[], currentHostTeam = 0): HandoffSeat | null {
  if (!Array.isArray(seats) || !Number.isInteger(currentHostTeam) || currentHostTeam < 0) return null
  const seenTeams = new Set<number>()
  const seenPeers = new Set<string>()
  for (const seat of seats) {
    if (!seat || !Number.isInteger(seat.team) || seat.team < 0 || seat.team > 7 || !peerIdPattern.test(seat.peerId)) return null
    if (seenTeams.has(seat.team) || seenPeers.has(seat.peerId)) return null
    seenTeams.add(seat.team)
    seenPeers.add(seat.peerId)
  }
  return seats
    .filter(seat => seat.human === true && seat.connected === true && seat.team !== currentHostTeam)
    .sort((a, b) => a.team - b.team || a.peerId.localeCompare(b.peerId))[0] ?? null
}

/** Rotate to the next connected human after a successor failed to confirm. */
export function nextHandoffSuccessor(seats: HandoffSeat[], currentHostTeam = 0, afterPeerId?: string): HandoffSeat | null {
  const first = chooseHandoffSuccessor(seats, currentHostTeam)
  if (!first) return null
  const eligible = seats.filter(seat => seat.human === true && seat.connected === true && seat.team !== currentHostTeam)
    .sort((a, b) => a.team - b.team || a.peerId.localeCompare(b.peerId))
  if (eligible.length < 2 || !afterPeerId) return first
  const current = eligible.findIndex(seat => seat.peerId === afterPeerId)
  return eligible[(current + 1 + eligible.length) % eligible.length] ?? first
}

/** A nonresponsive handoff candidate gets one bounded confirmation window. */
export function handoffCandidateTimedOut(startedAt: number, now: number, timeoutMs = 2500): boolean {
  return Number.isFinite(startedAt) && startedAt >= 0 && Number.isFinite(now) && now >= startedAt && Number.isFinite(timeoutMs) && timeoutMs > 0 && now - startedAt >= timeoutMs
}

export function nextLeaderEpoch(currentEpoch: number): number | null {
  return Number.isSafeInteger(currentEpoch) && currentEpoch >= 0 && currentEpoch < Number.MAX_SAFE_INTEGER
    ? currentEpoch + 1
    : null
}

/** Reject stale, duplicated, wrong-seat, wrong-round, or mismatched-tick offers. */
export function validateHostHandoffOffer(
  offer: unknown,
  current: HostHandoffPosition,
  successorTeam: number
): offer is HostHandoffOffer {
  if (!offer || typeof offer !== 'object') return false
  const value = offer as Partial<HostHandoffOffer>
  const nextEpoch = nextLeaderEpoch(current.leaderEpoch)
  const checkpoint = value.checkpoint
  return nextEpoch !== null && value.version === 1 &&
    value.previousHostTeam === current.hostTeam && value.nextHostTeam === successorTeam &&
    value.leaderEpoch === nextEpoch && value.roundId === current.roundId &&
    Number.isSafeInteger(value.tick) && Number(value.tick) >= current.tick &&
    !!checkpoint && typeof checkpoint === 'object' &&
    Number.isSafeInteger(checkpoint.version) && typeof checkpoint.hash === 'string' &&
    checkpoint.hash.length >= 8 && checkpoint.hash.length <= 128 &&
    !!checkpoint.state && typeof checkpoint.state === 'object' &&
    checkpoint.state.tick === value.tick
}
