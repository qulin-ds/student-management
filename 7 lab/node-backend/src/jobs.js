import { Queue, Worker } from 'bullmq'
import IORedis from 'ioredis'
import { autoSync, embeddingSize, redisUrl, syncIntervalMs, telegramConfigured } from './config.js'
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

async function saveCheckpoint(job, messages, carry, totals) {
  if (!messages.length) return carry
  const chunks = chunkMessages(carry ? [carry, ...messages] : messages)
  for (let offset = 0; offset < chunks.length; offset += 16) {
    const batch = chunks.slice(offset, offset + 16)
    const progress = {
      processedChunks: totals.chunks + offset,
      processedMessages: totals.messages + messages.length,
    }
    await job.updateProgress({ ...progress, stage: 'embedding' })
    const vectors = await embed(batch.map((chunk) => chunk.text))
    if (vectors.length !== batch.length || vectors.some((vector) => vector.length !== embeddingSize)) {
      throw new Error('Модель эмбеддингов вернула векторы неожиданного размера. Проверьте EMBEDDING_MODEL.')
    }
    await job.updateProgress({ ...progress, stage: 'saving' })
    await upsertChunks(batch, vectors)
  }

  // Commit counters and cursor together. Replaying a batch overwrites the same Qdrant IDs.
  const transaction = connection.multi()
  for (const { id, text, author, date } of messages) {
    transaction.hset(messageHashKey, String(id), JSON.stringify({ id, text, author, date }))
  }
  const statsKey = 'telegram-rag:stats'
  transaction.hincrby(statsKey, 'messages', messages.length)
  transaction.hincrby(statsKey, 'chunks', chunks.length)
  transaction.hsetnx(statsKey, 'firstDate', messages[0].date)
  transaction.hset(statsKey, 'lastDate', messages.at(-1).date)
  transaction.set(cursorKey, messages.at(-1).id)
  const results = await transaction.exec()
  if (!results) throw new Error('Redis отменил сохранение индекса.')
  for (const [error] of results) {
    if (error) throw error
  }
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

  for await (const message of getMessages({ afterId })) {
    pending.push(message)
    scanned += 1
    if (pending.length >= checkpointSize) {
      carry = await saveCheckpoint(job, pending, carry, totals)
      pending = []
      const progress = { stage: 'telegram', processedChunks: totals.chunks, totalChunks: 0, processedMessages: scanned }
      await job.updateProgress(progress)
      console.log(`[telegram] job=${job.id} checkpoint id=${carry.id} messages=${scanned} chunks=${totals.chunks} elapsed=${Math.round((Date.now() - startedAt) / 1000)}s`)
    }
  }

  if (pending.length) carry = await saveCheckpoint(job, pending, carry, totals)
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
  if (!autoSync || !telegramConfigured) {
    await ragQueue.removeRepeatable('telegram-sync', { every: syncIntervalMs }, 'telegram-periodic-sync')
    return
  }
  await ragQueue.add('telegram-sync', {}, {
    jobId: 'telegram-periodic-sync',
    repeat: { every: syncIntervalMs },
    removeOnComplete: 5,
    removeOnFail: 20,
  })
}

export async function startIndexJob() {
  const existing = await ragQueue.getJobs(['active', 'waiting'], 0, 0)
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
