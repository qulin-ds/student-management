import { selectSources, formatAnswer } from './rag-sources.js'
import { telegramConfigured } from './config.js'
import { requireUser, readBody, sendJson } from './http.js'
import { startIndexJob, getJob, getIndexStats, ragQueue } from './jobs.js'
import { embed, generateAnswer } from './models.js'
import { searchChunks } from './vector-store.js'

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 })
}

export async function handleRagRequest(request, response, url) {
  const route = url.pathname.replace(/^\/api\/rag\/?/, '')
  if (route === 'index' && request.method === 'POST') {
    await requireUser(request, true)
    if (!telegramConfigured) {
      return sendJson(response, 503, { message: 'Укажите ключи Telegram и выполните npm run telegram:login.' })
    }
    const job = await startIndexJob()
    return sendJson(response, 202, { jobId: job.id, state: await job.getState() })
  }
  if (route === 'status' && request.method === 'GET') {
    await requireUser(request)
    const jobs = await ragQueue.getJobs(['active', 'waiting', 'failed', 'completed'], 0, 4, false)
    return sendJson(response, 200, {
      telegramConfigured,
      stats: await getIndexStats(),
      jobs: await Promise.all(jobs.map(async (job) => ({
        id: job.id,
        timestamp: job.timestamp,
        state: await job.getState(),
        progress: job.progress,
        result: job.returnvalue,
        error: job.failedReason || null,
      }))),
    })
  }
  const jobMatch = route.match(/^jobs\/([^/]+)$/)
  if (jobMatch && request.method === 'GET') {
    await requireUser(request)
    const job = await getJob(decodeURIComponent(jobMatch[1]))
    return job
      ? sendJson(response, 200, job)
      : sendJson(response, 404, { message: 'Задание не найдено.' })
  }
  if (route === 'ask' && request.method === 'POST') {
    await requireUser(request)
    const rawBody = await readBody(request)
    let body
    try {
      body = JSON.parse(rawBody.toString('utf8'))
    } catch {
      throw badRequest('Передайте вопрос в формате JSON.')
    }
    const question = typeof body?.question === 'string' ? body.question.trim() : ''
    if (question.length < 3 || question.length > 1000) throw badRequest('Вопрос должен содержать от 3 до 1000 символов.')
    const stats = await getIndexStats()
    if (!Number(stats.chunks)) {
      return sendJson(response, 409, {
        message: 'Индекс пока пуст. Дождитесь загрузки сообщений из Telegram.',
      })
    }
    const [vector] = await embed([question])
    const chunks = await searchChunks(vector, 16)
    const matches = selectSources(chunks, question)
    const { sources: selected, missing, summary } = matches.length
      ? await generateAnswer(question, matches)
      : { sources: [], missing: [] }
    if (!selected.length) {
      return sendJson(response, 200, {
        matchCount: 0,
        answer: 'Подходящие сообщения не найдены.',
        sources: [],
      })
    }
    const sources = selected.map(({ id, text, author, date }) => ({ id, text, author, date }))
    return sendJson(response, 200, {
      matchCount: sources.length,
      answer: formatAnswer(question, selected, missing, summary),
      sources,
    })
  }
  return sendJson(response, 404, { message: 'Маршрут RAG не найден.' })
}
