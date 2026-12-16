<script setup lang="ts">
import { errorStatus } from '~~/shared/utils/api-error'

definePageMeta({ requiresAuth: true })

interface RagMessage {
  id: number
  text: string
  author: string
  date: string
}

interface RagJob {
  id: string
  timestamp?: number
  state: string
  progress?: {
    stage?: string
    processedChunks?: number
    totalChunks?: number
    processedMessages?: number
  }
  result?: { processedMessages: number; processedChunks: number }
  error?: string | null
}

interface RagEvent {
  type: string
  jobId?: string
  stage?: string
  processedChunks?: number
  totalChunks?: number
  processedMessages?: number
  error?: string
  result?: RagJob['result']
}

interface IndexStats {
  messages?: string
  chunks?: string
  firstDate?: string
  lastDate?: string
}

const auth = useAuth()
const question = ref('')
const answer = ref('')
const matchCount = ref<number | null>(null)
const sources = ref<RagMessage[]>([])
const asking = ref(false)
const pageError = ref('')
const job = ref<RagJob | null>(null)
const stats = ref<IndexStats>({})
const indexLoading = ref(false)
const socketState = ref<'connecting' | 'connected' | 'disconnected'>('connecting')
const telegramConfigured = ref<boolean | null>(null)
let disposed = false
let socket: WebSocket | undefined
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let statusTimer: ReturnType<typeof setInterval> | undefined

const isAdmin = computed(() => auth.user.value?.role === 'ADMIN')
const stageLabel = computed(() => ({
  telegram: 'Загрузка новых сообщений из Telegram',
  embedding: 'Подготовка фрагментов и эмбеддингов',
  saving: 'Сохранение в векторное хранилище',
}[job.value?.progress?.stage ?? ''] ?? 'Задание выполняется'))
const progressPercent = computed(() => {
  const progress = job.value?.progress
  if (!progress?.totalChunks) return 0
  return Math.min(100, Math.round((progress.processedChunks ?? 0) / progress.totalChunks * 100))
})

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }).format(date)
}

function apiError(cause: unknown, fallback: string) {
  const error = cause as { data?: { message?: string }; message?: string }
  if (errorStatus(cause) === 401) return 'Сессия истекла. Войдите в систему снова.'
  return error.data?.message ?? error.message ?? fallback
}

async function loadStatus() {
  try {
    const result = await $fetch<{ jobs: RagJob[]; telegramConfigured: boolean; stats?: IndexStats }>('/api/rag/status')
    telegramConfigured.value = result.telegramConfigured
    stats.value = result.stats ?? {}
    const latest = result.jobs.find((item) => ['active', 'waiting', 'delayed'].includes(item.state))
      ?? result.jobs.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))[0]
    if (latest) job.value = latest
  } catch (cause) {
    if (errorStatus(cause) !== 401) pageError.value = apiError(cause, 'Не удалось получить состояние индексации.')
  }
}

function connectSocket() {
  if (import.meta.server) return
  if (socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) return
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  socket = new WebSocket(`${protocol}//${location.host}/ws`)
  socketState.value = 'connecting'
  socket.addEventListener('open', () => { socketState.value = 'connected' })
  socket.addEventListener('message', (message) => {
    let event: RagEvent
    try { event = JSON.parse(String(message.data)) as RagEvent } catch { return }
    if (!event.type.startsWith('rag.') || !event.jobId) return
    const current: RagJob = job.value?.id === event.jobId
      ? job.value
      : { id: event.jobId, state: 'active' }
    if (event.type === 'rag.progress') {
      current.state = 'active'
      current.progress = {
        stage: event.stage,
        processedChunks: event.processedChunks,
        totalChunks: event.totalChunks,
        processedMessages: event.processedMessages,
      }
    } else if (event.type === 'rag.completed') {
      current.state = 'completed'
      current.result = event.result
    } else if (event.type === 'rag.failed') {
      current.state = 'failed'
      current.error = event.error
    }
    job.value = current
  })
  socket.addEventListener('close', () => {
    socketState.value = 'disconnected'
    if (disposed) return
    reconnectTimer = setTimeout(connectSocket, 3000)
  })
  socket.addEventListener('error', () => socket?.close())
}

async function startIndexing() {
  indexLoading.value = true
  pageError.value = ''
  try {
    const result = await $fetch<{ jobId: string; state: string }>('/api/rag/index', { method: 'POST' })
    job.value = { id: result.jobId, state: result.state }
    await loadStatus()
  } catch (cause) {
    pageError.value = apiError(cause, 'Не удалось запустить синхронизацию Telegram.')
  } finally {
    indexLoading.value = false
  }
}

async function ask() {
  if (question.value.trim().length < 3) return
  asking.value = true
  answer.value = ''
  matchCount.value = null
  sources.value = []
  pageError.value = ''
  try {
    const result = await $fetch<{ answer: string; matchCount: number; sources: RagMessage[] }>('/api/rag/ask', {
      method: 'POST',
      body: { question: question.value.trim() },
    })
    answer.value = result.answer
    matchCount.value = result.matchCount
    sources.value = result.sources
  } catch (cause) {
    pageError.value = apiError(cause, 'Не удалось получить ответ по сообщениям чата.')
  } finally {
    asking.value = false
  }
}

onMounted(() => {
  connectSocket()
  void loadStatus()
  statusTimer = setInterval(() => { void loadStatus() }, 5000)
})
onBeforeUnmount(() => {
  disposed = true
  if (reconnectTimer) clearTimeout(reconnectTimer)
  if (statusTimer) clearInterval(statusTimer)
  socket?.close()
})
</script>

<template>
  <section class="rag-page">
    <header class="rag-heading">
      <div>
        <p class="eyebrow">ВЯЗЬМА БАРАХОЛКА</p>
        <h1>Поиск по объявлениям</h1>
        <p>Задайте вопрос — ответ будет основан на сообщениях чата и сопровожден источниками.</p>
      </div>
      <span class="connection" :data-state="socketState">
        {{ socketState === 'connected' ? 'Обновления подключены' : 'Подключение к обновлениям…' }}
      </span>
    </header>

    <section v-if="isAdmin" class="index-card" aria-labelledby="index-title">
      <div class="index-card__top">
        <div>
          <h2 id="index-title">Индекс чата</h2>
          <p>Сервис загружает историю напрямую из Telegram и проверяет новые сообщения каждую минуту.</p>
        </div>
        <button type="button" class="primary-button" :disabled="!telegramConfigured || indexLoading || ['active', 'waiting', 'delayed'].includes(job?.state ?? '')" @click="startIndexing">
          {{ indexLoading ? 'Запуск…' : 'Обновить из Telegram' }}
        </button>
      </div>
      <p v-if="telegramConfigured === false" class="error-text" role="alert">
        Telegram не настроен. Заполните TELEGRAM_API_ID и TELEGRAM_API_HASH в .env,
        выполните npm run telegram:login в node-backend и пересоздайте контейнер Node.js.
      </p>
      <div v-else-if="job" class="job-state" aria-live="polite">
        <p v-if="stats.messages" class="index-summary">
          В индексе: {{ Number(stats.messages).toLocaleString('ru-RU') }} сообщений ·
          {{ Number(stats.chunks ?? 0).toLocaleString('ru-RU') }} фрагментов
          <span v-if="stats.firstDate && stats.lastDate"> · {{ formatDate(stats.firstDate) }} — {{ formatDate(stats.lastDate) }}</span>
        </p>
        <div class="job-state__line">
          <strong>
            {{ job.state === 'active' ? stageLabel : job.state === 'waiting' || job.state === 'delayed' ? 'Задание в очереди' : job.state === 'completed' ? 'Последняя синхронизация завершена' : job.state === 'failed' ? 'Индексация завершилась ошибкой' : 'Ожидание первой индексации' }}
          </strong>
          <span>ID {{ job.id }}</span>
        </div>
        <div v-if="['active', 'waiting', 'delayed'].includes(job.state)" class="progress-track" role="progressbar" :aria-valuenow="progressPercent" aria-valuemin="0" aria-valuemax="100">
          <span :style="{ width: `${progressPercent}%` }" />
        </div>
        <p v-if="job.state === 'active' && job.progress">
          Фрагментов обработано: {{ job.progress.processedChunks ?? 0 }} <span v-if="job.progress.totalChunks">из {{ job.progress.totalChunks }}</span>
          <span v-if="job.progress.processedMessages"> · сообщений: {{ job.progress.processedMessages }}</span>
        </p>
        <p v-else-if="job.state === 'active'">Получение сообщений и подготовка фрагментов…</p>
        <p v-if="job.state === 'completed' && job.result">Добавлено сообщений: {{ job.result.processedMessages }} · фрагментов: {{ job.result.processedChunks }}</p>
        <p v-if="job.state === 'failed'" class="error-text" role="alert">{{ job.error || 'Причина ошибки не получена.' }}</p>
      </div>
      <p v-else class="muted">Индексация ещё не запускалась.</p>
    </section>

    <p v-if="pageError" class="page-error" role="alert">{{ pageError }}</p>

    <section class="question-card" aria-labelledby="question-title">
      <h2 id="question-title">Вопрос по переписке</h2>
      <form @submit.prevent="ask">
        <label for="rag-question">Например: «Кто продаёт настольные игры и по какой цене?»</label>
        <textarea id="rag-question" v-model="question" rows="3" maxlength="1000" required minlength="3" placeholder="Введите вопрос об объявлениях…" />
        <button class="primary-button" type="submit" :disabled="asking || question.trim().length < 3">
          {{ asking ? 'Ищем в сообщениях…' : 'Найти ответ' }}
        </button>
      </form>
    </section>

    <section v-if="answer" class="answer-card" aria-live="polite">
      <h2>Ответ</h2>
      <p class="match-count">Подходящих сообщений: {{ matchCount ?? sources.length }}</p>
      <p class="answer-text">{{ answer }}</p>
      <div v-if="sources.length" class="source-list">
        <h3>Сообщения-источники</h3>
        <article v-for="source in sources" :key="source.id" class="source-item">
          <blockquote>{{ source.text }}</blockquote>
          <p>{{ source.author }} · {{ formatDate(source.date) }} · ID {{ source.id }}</p>
        </article>
      </div>
      <p v-else class="muted">Подтверждающие сообщения не найдены.</p>
    </section>
  </section>
</template>

<style scoped>
.rag-page { display: grid; gap: 1.25rem; max-width: 58rem; margin: 0 auto; }
.rag-heading, .index-card__top, .job-state__line { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
.rag-heading h1 { margin: 0.25rem 0 0.5rem; }
.rag-heading p, .index-card p { color: #64748b; }
.eyebrow { margin: 0; color: #315d4a; font-size: 0.78rem; font-weight: 700; letter-spacing: 0.08em; }
.connection { flex: 0 0 auto; padding: 0.35rem 0.6rem; border-radius: 999px; background: #edf2ef; font-size: 0.8rem; }
.connection[data-state="connected"] { color: #205a3c; background: #e4f4e9; }
.index-card, .question-card, .answer-card { padding: 1.25rem; background: #fff; border: 1px solid #dfe7e2; border-radius: 1rem; box-shadow: 0 8px 26px #14231b0b; }
.index-card h2, .question-card h2, .answer-card h2 { margin: 0 0 0.5rem; }
.index-card__top p { margin: 0.4rem 0 0; }
.job-state { margin-top: 1.1rem; padding-top: 1rem; border-top: 1px solid #e8eee9; }
.job-state__line span { color: #64748b; font-size: 0.8rem; overflow-wrap: anywhere; }
.job-state p { margin: 0.55rem 0 0; }
.progress-track { height: 0.55rem; margin-top: 0.8rem; overflow: hidden; border-radius: 1rem; background: #e9efeb; }
.progress-track span { display: block; height: 100%; background: #4b936a; transition: width 180ms ease; }
.question-card form { display: grid; gap: 0.75rem; }
.question-card label { color: #54645a; }
.question-card textarea { width: 100%; resize: vertical; padding: 0.75rem; border: 1px solid #cbd7ce; border-radius: 0.65rem; font: inherit; }
.question-card .primary-button { justify-self: start; }
.answer-text { white-space: pre-wrap; line-height: 1.6; }
.match-count { margin: 0.5rem 0; color: #285d46; font-weight: 700; }
.source-list { display: grid; gap: 0.75rem; margin-top: 1.25rem; }
.source-list h3 { margin: 0; }
.source-item { padding: 0.9rem 1rem; border-left: 3px solid #6b9b7c; border-radius: 0.4rem; background: #f5f8f6; }
.source-item blockquote { margin: 0; white-space: pre-wrap; line-height: 1.5; }
.source-item p { margin: 0.7rem 0 0; color: #596a60; font-size: 0.87rem; }
.page-error, .error-text { color: #a32626 !important; }
.muted { color: #64748b; }
@media (max-width: 700px) { .rag-heading, .index-card__top { flex-direction: column; } .connection { align-self: flex-start; } }
</style>
