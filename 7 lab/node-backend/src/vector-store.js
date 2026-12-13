import { createHash } from 'node:crypto'
import { embeddingSize, qdrantCollection, qdrantUrl } from './config.js'

async function request(path, options = {}) {
  let response
  try {
    response = await fetch(`${qdrantUrl}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw new Error('Qdrant недоступен. Проверьте состояние контейнера.')
  }
  if (!response.ok) {
    const detail = await response.text()
    throw new Error(`Ошибка Qdrant (${response.status}): ${detail.slice(0, 400)}`)
  }
  return response.status === 204 ? null : response.json()
}

export async function ensureCollection() {
  const collections = await request('/collections')
  if (collections.result.collections.some((collection) => collection.name === qdrantCollection)) return
  await request(`/collections/${encodeURIComponent(qdrantCollection)}`, {
    method: 'PUT',
    body: JSON.stringify({ vectors: { size: embeddingSize, distance: 'Cosine' } }),
  })
}

function pointId(chatId, chunkId) {
  const hash = createHash('sha256').update(`${chatId}:${chunkId}`).digest('hex').slice(0, 32).split('')
  hash[12] = '5'
  hash[16] = ((parseInt(hash[16], 16) & 3) | 8).toString(16)
  const value = hash.join('')
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`
}

export async function upsertChunks(chunks, vectors) {
  await ensureCollection()
  const points = chunks.map((chunk, index) => ({
    id: pointId(chunk.chatId, chunk.id),
    vector: vectors[index],
    payload: {
      text: chunk.text,
      chatId: chunk.chatId,
      messageIds: chunk.messages.map((message) => message.id),
      messages: chunk.messages,
      firstDate: chunk.messages[0]?.date,
      lastDate: chunk.messages.at(-1)?.date,
    },
  }))
  for (let index = 0; index < points.length; index += 64) {
    await request(`/collections/${encodeURIComponent(qdrantCollection)}/points?wait=true`, {
      method: 'PUT',
      body: JSON.stringify({ points: points.slice(index, index + 64) }),
    })
  }
}

export async function searchChunks(vector, limit = 6) {
  await ensureCollection()
  const result = await request(`/collections/${encodeURIComponent(qdrantCollection)}/points/search`, {
    method: 'POST',
    body: JSON.stringify({ vector, limit, with_payload: true, score_threshold: 0.4 }),
  })
  return result.result.map((point) => ({
    id: point.id,
    score: point.score,
    ...point.payload,
  }))
}
