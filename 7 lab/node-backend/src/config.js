export const javaApiBase = (
  process.env.JAVA_API_BASE ?? 'http://backend:8080/api'
).replace(/\/$/, '')
export const port = Number(process.env.PORT ?? 3001)
export const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379'
export const qdrantUrl = (process.env.QDRANT_URL ?? 'http://localhost:6333').replace(/\/$/, '')
export const ollamaUrl = (process.env.OLLAMA_URL ?? 'http://localhost:11434').replace(/\/$/, '')
export const embeddingModel = process.env.EMBEDDING_MODEL ?? 'bge-m3'
export const llmModel = process.env.LLM_MODEL ?? 'qwen2.5:3b'
export const telegramApiId = Number(process.env.TELEGRAM_API_ID ?? process.env.TELEGRAM_ID ?? 0)
export const telegramApiHash = process.env.TELEGRAM_API_HASH ?? process.env.TELEGRAM_HASH ?? ''
export const telegramSession = process.env.TELEGRAM_SESSION ?? ''
export const telegramConfigured = Boolean(telegramApiId && telegramApiHash && telegramSession)
export const telegramChat = process.env.TELEGRAM_CHAT ?? 'ВЯЗЬМА БАРАХОЛКА'
export const syncIntervalMs = Number(process.env.TELEGRAM_SYNC_INTERVAL_MS ?? 60000)
export const autoSync = (process.env.TELEGRAM_AUTO_SYNC ?? 'true') === 'true'
export const qdrantCollection = process.env.QDRANT_COLLECTION ?? 'vyazma_barakholka'
export const embeddingSize = 1024
export const maxChunkChars = 2200
export const maxChunkMessages = 8
export const studentFields = [
  'ISU',
  'name',
  'group',
  'dormitory',
  'room',
  'checkin_date',
  'is_foreign',
  'note',
]
export const csvFields = [...studentFields, '_snapshot']
export const maximumBodySize = 10 * 1024 * 1024

