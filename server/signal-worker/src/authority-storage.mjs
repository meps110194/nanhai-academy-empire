const FORMAT_VERSION = 1
const MAX_RECORD_BYTES = 7 * 1024 * 1024
const CHUNK_CODE_UNITS = 64 * 1024
const MAX_INDEX_ENTRIES = 64

function chunkText(value) {
  const chunks = []
  let chunk = ''
  for (const character of value) {
    if (chunk.length + character.length > CHUNK_CODE_UNITS) {
      chunks.push(chunk)
      chunk = ''
    }
    chunk += character
  }
  if (chunk || chunks.length === 0) chunks.push(chunk)
  return chunks
}

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function writeAuthorityRecord(storage, prefix, record, index) {
  if (index && (typeof index.key !== 'string' || typeof index.value !== 'string' || !index.key || !index.value)) throw new TypeError('Authority room index requires a key and value')
  const serialized = JSON.stringify(record)
  const bytes = new TextEncoder().encode(serialized).byteLength
  if (bytes > MAX_RECORD_BYTES) throw new Error(`Authority room checkpoint exceeds the ${MAX_RECORD_BYTES}-byte durable record limit`)
  const chunks = chunkText(serialized)
  const hash = await sha256(serialized)
  const headerKey = `${prefix}:head`
  const chunkKey = index => `${prefix}:chunk:${index}`
  await storage.transaction(async transaction => {
    const previous = await transaction.get(headerKey)
    let nextIndex
    if (index) {
      const currentIndex = await transaction.get(index.key)
      if (currentIndex !== undefined && (!Array.isArray(currentIndex) || currentIndex.some(value => typeof value !== 'string' || !value))) throw new Error('Authority room index is corrupt')
      nextIndex = [...new Set(currentIndex ?? [])]
      if (!nextIndex.includes(index.value)) nextIndex.push(index.value)
      if (nextIndex.length > MAX_INDEX_ENTRIES) throw new Error('Authority room index is full')
      nextIndex.sort()
    }
    const nextHeader = { formatVersion: FORMAT_VERSION, chunkCount: chunks.length, byteLength: bytes, hash }
    const entries = Object.fromEntries([[headerKey, nextHeader], ...chunks.map((chunk, index) => [chunkKey(index), chunk])])
    await transaction.put(entries)
    if (index) await transaction.put({ [index.key]: nextIndex })
    if (previous?.formatVersion === FORMAT_VERSION && Number.isInteger(previous.chunkCount)) {
      for (let index = chunks.length; index < previous.chunkCount; index++) await transaction.delete(chunkKey(index))
    }
  })
  return { bytes, chunks: chunks.length, hash }
}

export async function readAuthorityRecord(storage, prefix) {
  return storage.transaction(async transaction => {
    const header = await transaction.get(`${prefix}:head`)
    if (!header || header.formatVersion !== FORMAT_VERSION || !Number.isInteger(header.chunkCount) || header.chunkCount < 1 || header.chunkCount > 128 || !Number.isInteger(header.byteLength) || header.byteLength < 0 || header.byteLength > MAX_RECORD_BYTES || typeof header.hash !== 'string' || !/^[a-f0-9]{64}$/.test(header.hash)) return null
    const chunks = []
    for (let index = 0; index < header.chunkCount; index++) {
      const chunk = await transaction.get(`${prefix}:chunk:${index}`)
      if (typeof chunk !== 'string') return null
      chunks.push(chunk)
    }
    const serialized = chunks.join('')
    if (new TextEncoder().encode(serialized).byteLength !== header.byteLength || await sha256(serialized) !== header.hash) return null
    try { return JSON.parse(serialized) } catch { return null }
  })
}

export async function deleteAuthorityRecord(storage, prefix, index) {
  if (index && (typeof index.key !== 'string' || typeof index.value !== 'string' || !index.key || !index.value)) throw new TypeError('Authority room index requires a key and value')
  await storage.transaction(async transaction => {
    const header = await transaction.get(`${prefix}:head`)
    await transaction.delete(`${prefix}:head`)
    if (header?.formatVersion === FORMAT_VERSION && Number.isInteger(header.chunkCount) && header.chunkCount > 0 && header.chunkCount <= 128) {
      for (let index = 0; index < header.chunkCount; index++) await transaction.delete(`${prefix}:chunk:${index}`)
    }
    if (index) {
      const currentIndex = await transaction.get(index.key)
      if (Array.isArray(currentIndex)) await transaction.put({ [index.key]: currentIndex.filter(value => value !== index.value) })
    }
  })
}

export function isAuthorityRecordHeader(value) {
  return Boolean(value && typeof value === 'object' && value.formatVersion === FORMAT_VERSION && Number.isInteger(value.chunkCount) && value.chunkCount >= 1 && value.chunkCount <= 128)
}
