import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import WebSocket from 'ws'

const endpoint = process.env.SIGNAL_URL || 'wss://nanhai-conquest-signal.vote-platform-api.workers.dev'
const origin = process.env.SIGNAL_ORIGIN || 'https://polik18.github.io'
const timeoutMs = 10_000

function connect() {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(endpoint, { headers: { Origin: origin } })
    const onError = error => reject(error)
    socket.once('open', () => {
      socket.off('error', onError)
      resolve(socket)
    })
    socket.once('error', onError)
  })
}

function waitFor(socket, predicate, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(`${label} timeout after ${timeoutMs}ms`)), timeoutMs)
    const onMessage = data => {
      let message
      try { message = JSON.parse(data.toString()) } catch { return }
      if (predicate(message)) finish(null, message)
      else if (message.type === 'error') finish(new Error(`${label}: ${message.message || 'Worker returned an error'}`))
    }
    const finish = (error, message) => {
      clearTimeout(timer)
      socket.off('message', onMessage)
      if (error) reject(error)
      else resolve(message)
    }
    socket.on('message', onMessage)
  })
}

function close(socket) {
  if (!socket || socket.readyState === WebSocket.CLOSED) return Promise.resolve()
  return new Promise(resolve => {
    const timer = setTimeout(resolve, 1_000)
    socket.once('close', () => {
      clearTimeout(timer)
      resolve()
    })
    if (socket.readyState === WebSocket.CONNECTING) socket.once('open', () => socket.close())
    else socket.close()
  })
}

let host
let guest
try {
  host = await connect()
  const createdPromise = waitFor(host, message => message.type === 'created', 'room creation')
  host.send(JSON.stringify({ type: 'create', capacity: 2 }))
  const created = await createdPromise
  assert.equal(created.capacity, 2)

  guest = await connect()
  const joinedPromise = waitFor(guest, message => message.type === 'joined', 'guest join')
  const peerJoinedPromise = waitFor(host, message => message.type === 'peer-joined', 'host peer notification')
  const clientId = `pages-live-${randomUUID()}`
  guest.send(JSON.stringify({ type: 'join', code: created.code, clientId, nickname: 'Pages smoke' }))
  const joined = await joinedPromise
  const peerJoined = await peerJoinedPromise

  assert.equal(joined.peerId, 'p1')
  assert.match(joined.seatToken || '', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  assert.equal(peerJoined.peerId, 'p1')
  console.log(`Live Signal Worker join contract passed for room ${created.code}.`)
} finally {
  await close(guest)
  await close(host)
}
