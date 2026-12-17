import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import IORedis from 'ioredis'
import { once } from 'node:events'

test('RAG API, очередь Redis и поиск в Qdrant', { skip: process.env.RAG_INTEGRATION !== '1' }, async (t) => {
  // Only use isolated test containers. Java and Ollama are simulated.
  process.env.REDIS_URL = 'redis://127.0.0.1:16379/14'
  process.env.QDRANT_URL = 'http://127.0.0.1:16333'
  process.env.QDRANT_COLLECTION = 'rag_test'
  process.env.TELEGRAM_SESSION = ''
  const vector = Array(1024).fill(0.01)
  const stub = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => { body += chunk })
    request.on('end', () => {
      const requestBody = body ? JSON.parse(body) : {}
      const replies = {
        '/auth/me': { role: 'ADMIN' },
        '/api/embed': { embeddings: [vector] },
      }
      const reply = request.url === '/api/chat'
        ? requestBody.format
          ? { message: { content: JSON.stringify({ sources: [1], missing: [] }) } }
          : { message: { content: 'Стол — 500 ₽.' } }
        : replies[request.url]
      response.end(JSON.stringify(reply))
    })
  })
  stub.listen(0, '127.0.0.1')
  await once(stub, 'listening')
  t.after(() => stub.close())
  process.env.JAVA_API_BASE = process.env.OLLAMA_URL = 'http://127.0.0.1:' + stub.address().port
  const { handleRequest } = await import('../src/routes.js')
  const { closeJobs, scheduleTelegramSync } = await import('../src/jobs.js')
  t.after(closeJobs)
  await scheduleTelegramSync()
  const { upsertChunks } = await import('../src/vector-store.js')
  const { chunkMessages } = await import('../src/chunking.js')
  const chunks = chunkMessages([{ id: 8, chatId: '23', text: 'Продам стол 500 ₽', author: 'Анна', date: '2026-01-01' }])
  await upsertChunks(chunks, [vector])
  const server = createServer(handleRequest)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const api = (path, body) => fetch('http://127.0.0.1:' + server.address().port + '/api/rag/' + path, {
    headers: { authorization: 'Bearer test' },
    method: body ? 'POST' : 'GET',
    body,
  })
  assert.equal((await (await api('status')).json()).telegramConfigured, false)
  assert.equal((await api('index', '{}')).status, 503)
  assert.equal((await api('ask', 'null')).status, 400)
  const redis = new IORedis(process.env.REDIS_URL)
  t.after(() => redis.quit())
  await redis.hset('telegram-rag:stats', 'chunks', '0')
  assert.equal((await api('ask', '{"question":"Ищу стол"}')).status, 409)
  await redis.hset('telegram-rag:stats', 'chunks', '1')
  const result = await (await api('ask', JSON.stringify({ question: 'Кто продаёт стол?' }))).json()
  assert.equal(result.matchCount, 1)
  assert.equal(result.answer, 'Стол — 500 ₽.')
  assert.deepEqual(result.sources, chunks[0].messages)
})
