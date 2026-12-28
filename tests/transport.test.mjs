import test from 'node:test'
import assert from 'node:assert/strict'
import { encodePeerPacket, PeerPacketAssembler } from '../src/v2/transport.ts'

test('P2P oversized JSON is split into bounded packets and reassembles out of order', () => {
  const packetPrefix = JSON.stringify({ type: 'snapshot', state: { label: '南海戰場', payload: '' } }).slice(0, -3)
  const value = { type: 'snapshot', state: { label: '南海戰場', payload: 'x'.repeat(16_000 - packetPrefix.length - 1) + '🛩️' + 'x'.repeat(285_000) } }
  assert.ok(JSON.stringify(value).length > 256_000, 'fixture must exceed the former 256 KB hard rejection threshold')
  const packets = encodePeerPacket(value, 'transport-test-packet-0001')
  assert.ok(packets && packets.length > 2)
  assert.ok(packets.every(packet => packet.length < 17_000), 'each fragment envelope must stay small enough for RTCDataChannel')
  const assembler = new PeerPacketAssembler()
  let encoded = null
  for (const raw of packets.slice().reverse()) encoded = assembler.accept(JSON.parse(raw), 100)
  assert.deepEqual(JSON.parse(encoded), value)
})

test('P2P transport assembly ignores duplicate fragments, expires stale packets and rejects conflicting duplicates', () => {
  const packets = encodePeerPacket({ payload: 'x'.repeat(20_000) }, 'transport-test-packet-0002')
  assert.ok(packets && packets.length > 1)
  const fragments = packets.map(packet => JSON.parse(packet))
  const assembler = new PeerPacketAssembler()
  assert.equal(assembler.accept(fragments[0], 0), null)
  assert.equal(assembler.accept(fragments[0], 1), null, 'identical retransmission must not count twice')
  for (let index = 1; index < fragments.length; index++) assembler.accept(fragments[index], 2)

  const expiring = new PeerPacketAssembler()
  assert.equal(expiring.accept(fragments[0], 0), null)
  assert.equal(expiring.accept(fragments[1], 16_000), null, 'expired partial packet must not join a later fragment')

  const conflicting = new PeerPacketAssembler()
  assert.equal(conflicting.accept(fragments[0], 0), null)
  assert.equal(conflicting.accept({ ...fragments[0], payload: 'different' }, 1), null)
  assert.equal(conflicting.accept(fragments[1], 2), null, 'conflicting duplicate must discard the partial packet')
})

test('P2P packets beyond the bounded reassembly limit are rejected before transport', () => {
  assert.equal(encodePeerPacket({ payload: 'x'.repeat(1_300_001) }, 'transport-test-packet-0003'), null)
  const assembler = new PeerPacketAssembler()
  assert.equal(assembler.accept({ type: 'transport-fragment', id: 'transport-test-packet-0004', index: 0, total: 83, payload: 'x' }, 0), null)
})
