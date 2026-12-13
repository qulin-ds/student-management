import { Queue, Worker } from 'bullmq'
import IORedis from 'ioredis'
import { autoSync, redisUrl, syncIntervalMs } from './config.js'
import { chunkMessages } from './chunking.js'
import { embed } from './models.js'
import { getMessages } from './telegram.js'
import { upsertChunks } from './vector-store.js'
import { notifyRagSubscribers } from './realtime.js'

const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null })
export const ragQueue = new Queue('telegram-rag-index', { connection })
const cursorKey = 'telegram-rag:last-message-id'
const messageHashKey = 'telegram-rag:messages'
const checkpointSize = 100

async function saveCheckpoint(messages, carry, totals) {
  if (!messages.length) return carry
  const chunks = chunkMessages(carry ? [carry, ...messages] : messages)
  for (let offset = 0; offset < chunks.length; offset += 16) {
    const batch = chunks.slice(offset, offset + 16)
    const vectors = await embed(batch.map((chunk) => chunk.text))
    if (vectors.length !== batch.length || vectors.some((vector) => vector.length !== 1024)) {
      throw new Error('Модель эмбеддингов вернула векторы неожиданного размера. Проверьте EMBEDDING_MODEL.')
    }
    await upsertChunks(batch, vectors)
  }

  let newMessages = 0
  for (const message of messages) {
    newMessages += await connection.hsetnx(messageHashKey, String(message.id), JSON.stringify({
      id: message.id,
      text: message.text,
      author: message.author,
      date: message.date,
    }))
  }
  const dates = messages.map((message) => message.date).sort()
  const stats = await connection.hgetall('telegram-rag:stats')
  await connection.hset('telegram-rag:stats', {
    messages: Number(stats.messages ?? 0) + newMessages,
    chunks: Number(stats.chunks ?? 0) + chunks.length,
    firstDate: stats.firstDate && stats.firstDate < dates[0] ? stats.firstDate : dates[0],
    lastDate: stats.lastDate && stats.lastDate > dates.at(-1) ? stats.lastDate : dates.at(-1),
  })
  await connection.set(cursorKey, messages.at(-1).id)
  totals.messages += messages.length
  totals.chunks += chunks.length
  return messages.at(-1)
}

async function indexTelegram(job) {
  const afterId = Number(await connection.get(cursorKey) ?? 0)
  const totals = { messages: 0, chunks: 0 }
  const startedAt = Date.now()
  let pending = []
  let carry = null
  let scanned = 0
  console.log(`[telegram] job=${job.id} started afterId=${afterId}`)
  await job.updateProgress({ stage: 'telegram', processedChunks: 0, totalChunks: 0, processedMessages: 0 })
  notifyRagSubscribers({ type: 'rag.progress', jobId: job.id, stage: 'telegram', processedChunks: 0, totalChunks: 0 })

  for await (const message of getMessages({ afterId })) {
    pending.push(message)
    scanned += 1
    if (pending.length >= checkpointSize) {
      carry = await saveCheckpoint(pending, carry, totals)
      pending = []
      const progress = { stage: 'saving', processedChunks: totals.chunks, totalChunks: 0, processedMessages: scanned }
      await job.updateProgress(progress)
      notifyRagSubscribers({ type: 'rag.progress', jobId: job.id, ...progress })
      console.log(`[telegram] job=${job.id} checkpoint id=${carry.id} messages=${scanned} chunks=${totals.chunks} elapsed=${Math.round((Date.now() - startedAt) / 1000)}s`)
    }
  }

  if (pending.length) carry = await saveCheckpoint(pending, carry, totals)
  const lastMessageId = carry?.id ?? afterId
  const result = { processedMessages: totals.messages, processedChunks: totals.chunks, lastMessageId }
  console.log(`[telegram] job=${job.id} completed messages=${totals.messages} chunks=${totals.chunks} lastId=${lastMessageId} elapsed=${Math.round((Date.now() - startedAt) / 1000)}s`)
  return result
}

const worker = new Worker('telegram-rag-index', indexTelegram, {
  connection,
  concurrency: 1,
  lockDuration: 5 * 60 * 1000,
  stalledInterval: 60 * 1000,
})
worker.on('progress', (job, progress) => notifyRagSubscribers({ type: 'rag.progress', jobId: job.id, ...progress }))
worker.on('completed', (job, result) => notifyRagSubscribers({ type: 'rag.completed', jobId: job.id, result }))
worker.on('stalled', (jobId) => console.error(`[telegram] job=${jobId} stalled; it will be retried from the last Redis checkpoint`))
worker.on('error', (error) => console.error(`[bullmq] worker error: ${error.stack ?? error.message}`))
worker.on('failed', (job, error) => {
  console.error(`[telegram] job=${job?.id ?? 'unknown'} failed: ${error.stack ?? error.message}`)
  if (job) notifyRagSubscribers({ type: 'rag.failed', jobId: job.id, error: error.message })
})

export async function scheduleTelegramSync() {
  if (!autoSync) return
  await ragQueue.add('telegram-sync', {}, {
    jobId: 'telegram-periodic-sync',
    repeat: { every: syncIntervalMs },
    removeOnComplete: 5,
    removeOnFail: 20,
  })
}

export async function startIndexJob() {
  const existing = await ragQueue.getJobs(['active', 'waiting', 'delayed'], 0, 0)
  if (existing.length) return existing[0]
  return ragQueue.add('telegram-sync', { source: 'manual' }, {
    removeOnComplete: 50,
    removeOnFail: 100,
  })
}

export async function getJob(jobId) {
  const job = await ragQueue.getJob(jobId)
  if (!job) return null
  return {
    id: job.id,
    timestamp: job.timestamp,
    state: await job.getState(),
    progress: job.progress,
    result: job.returnvalue,
    error: job.failedReason || null,
  }
}

export async function getIndexStats() {
  return connection.hgetall('telegram-rag:stats')
}

export async function closeJobs() {
  await worker.close()
  await ragQueue.close()
  await connection.quit()
}
