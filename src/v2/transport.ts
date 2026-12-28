const PEER_PACKET_CHUNK_CHARS = 16_000
// Bound the worst-case UTF-8 payload (three bytes per UTF-16 code unit for
// BMP text) below the 5 MB per-channel send budget, including fragment headers.
const PEER_PACKET_MAX_CHARS = 1_300_000
const PEER_PACKET_MAX_PARTS = Math.ceil(PEER_PACKET_MAX_CHARS / PEER_PACKET_CHUNK_CHARS)
const PEER_PACKET_MAX_PENDING = 2
const PEER_PACKET_TTL_MS = 15_000

type PeerPacketFragment = {
  type: 'transport-fragment'
  id: string
  index: number
  total: number
  payload: string
}

type PendingPeerPacket = {
  total: number
  parts: Array<string | undefined>
  received: number
  chars: number
  createdAt: number
}

/** Split oversized P2P JSON messages into strings small enough for RTCDataChannel. */
export function encodePeerPacket(packet: unknown, id?: string): string[] | null {
  const encoded = JSON.stringify(packet)
  if (typeof encoded !== 'string' || encoded.length > PEER_PACKET_MAX_CHARS) return null
  if (encoded.length <= PEER_PACKET_CHUNK_CHARS) return [encoded]
  const packetId = id || crypto.randomUUID()
  const total = Math.ceil(encoded.length / PEER_PACKET_CHUNK_CHARS)
  if (total > PEER_PACKET_MAX_PARTS) return null
  const messages: string[] = []
  for (let index = 0; index < total; index++) {
    const fragment: PeerPacketFragment = {
      type: 'transport-fragment',
      id: packetId,
      index,
      total,
      payload: encoded.slice(index * PEER_PACKET_CHUNK_CHARS, (index + 1) * PEER_PACKET_CHUNK_CHARS),
    }
    messages.push(JSON.stringify(fragment))
  }
  return messages
}

/** Reassemble P2P packets with bounded memory, duplicate handling and expiry. */
export class PeerPacketAssembler {
  private pending = new Map<string, PendingPeerPacket>()

  accept(value: unknown, now = Date.now()): string | null {
    this.expire(now)
    if (!value || typeof value !== 'object') return null
    const fragment = value as Partial<PeerPacketFragment>
    if (fragment.type !== 'transport-fragment' || typeof fragment.id !== 'string' || !/^[a-zA-Z0-9-]{16,64}$/.test(fragment.id)) return null
    if (!Number.isInteger(fragment.index) || !Number.isInteger(fragment.total) || typeof fragment.payload !== 'string') return null
    const index = fragment.index as number
    const total = fragment.total as number
    const payload = fragment.payload
    if (total < 2 || total > PEER_PACKET_MAX_PARTS || index < 0 || index >= total || payload.length > PEER_PACKET_CHUNK_CHARS) return null

    let pending = this.pending.get(fragment.id)
    if (pending && pending.total !== total) {
      this.pending.delete(fragment.id)
      return null
    }
    if (!pending) {
      if (this.pending.size >= PEER_PACKET_MAX_PENDING) {
        const oldest = [...this.pending.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt)[0]
        if (oldest) this.pending.delete(oldest[0])
      }
      pending = { total, parts: Array.from({ length: total }), received: 0, chars: 0, createdAt: now }
      this.pending.set(fragment.id, pending)
    }

    const previous = pending.parts[index]
    if (previous !== undefined) {
      if (previous !== payload) this.pending.delete(fragment.id)
      return null
    }
    pending.parts[index] = payload
    pending.received++
    pending.chars += payload.length
    if (pending.chars > PEER_PACKET_MAX_CHARS) {
      this.pending.delete(fragment.id)
      return null
    }
    if (pending.received !== pending.total) return null
    this.pending.delete(fragment.id)
    return pending.parts.join('')
  }

  clear() { this.pending.clear() }

  private expire(now: number) {
    for (const [id, pending] of this.pending) if (now - pending.createdAt > PEER_PACKET_TTL_MS) this.pending.delete(id)
  }
}
