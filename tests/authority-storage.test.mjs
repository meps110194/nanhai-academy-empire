import test from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { deleteAuthorityRecord, readAuthorityRecord, writeAuthorityRecord } from '../server/signal-worker/src/authority-storage.mjs'

globalThis.crypto ??= webcrypto

class MemoryStorage {
  values = new Map()

  async get(key) { return this.values.get(key) }

  async transaction(callback) {
    const nextValues = new Map(this.values)
    const transaction = {
      get: async key => nextValues.get(key),
      put: async entries => {
        if (typeof entries === 'string') throw new TypeError('storage values require a key and value')
        for (const [key, value] of Object.entries(entries)) nextValues.set(key, value)
      },
      delete: async key => nextValues.delete(key),
    }
    const result = await callback(transaction)
    this.values = nextValues
    return result
  }
}

test('authority records round trip Unicode data across durable chunks', async () => {
  const storage = new MemoryStorage()
  const prefix = 'room:ABCD'
  const record = { version: 1, code: 'ABCD', note: '海陸空🌊'.repeat(20_000) }
  const written = await writeAuthorityRecord(storage, prefix, record)

  assert.ok(written.chunks > 1)
  assert.equal(written.bytes, new TextEncoder().encode(JSON.stringify(record)).byteLength)
  assert.deepEqual(await readAuthorityRecord(storage, prefix), record)
})

test('authority records remove old chunk tails when a record shrinks', async () => {
  const storage = new MemoryStorage()
  const prefix = 'room:EFGH'
  await writeAuthorityRecord(storage, prefix, { value: 'a'.repeat(70_000) })
  assert.equal(storage.values.has(`${prefix}:chunk:1`), true)

  await writeAuthorityRecord(storage, prefix, { value: 'small' })

  assert.equal(storage.values.has(`${prefix}:chunk:1`), false)
  assert.deepEqual(await readAuthorityRecord(storage, prefix), { value: 'small' })
})

test('authority records reject missing, modified, or invalidly deleted chunks', async () => {
  const storage = new MemoryStorage()
  const prefix = 'room:IJKL'
  await writeAuthorityRecord(storage, prefix, { value: 'a'.repeat(70_000) })
  storage.values.delete(`${prefix}:chunk:1`)
  assert.equal(await readAuthorityRecord(storage, prefix), null)

  await writeAuthorityRecord(storage, prefix, { value: 'a'.repeat(70_000) })
  storage.values.set(`${prefix}:chunk:1`, 'changed')
  assert.equal(await readAuthorityRecord(storage, prefix), null)

  await deleteAuthorityRecord(storage, prefix)
  assert.equal(await readAuthorityRecord(storage, prefix), null)
})

test('authority record writes and deletes update the bounded room index atomically', async () => {
  const storage = new MemoryStorage()
  const index = { key: 'rooms:index', value: 'ABCD23' }
  const prefix = 'room:ABCD23'

  await writeAuthorityRecord(storage, prefix, { code: index.value }, index)
  assert.deepEqual(await storage.get(index.key), [index.value])
  assert.deepEqual(await readAuthorityRecord(storage, prefix), { code: index.value })

  await deleteAuthorityRecord(storage, prefix, index)
  assert.deepEqual(await storage.get(index.key), [])
  assert.equal(await readAuthorityRecord(storage, prefix), null)
})
