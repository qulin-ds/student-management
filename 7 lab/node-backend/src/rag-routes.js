import { requireUser, readBody, sendJson } from './http.js'
import { startIndexJob, getJob, getIndexStats, ragQueue } from './jobs.js'
import { embed, generateAnswer } from './models.js'
import { searchChunks } from './vector-store.js'

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 })
}

const queryStopWords = new Set([
  'кто', 'что', 'где', 'когда', 'есть', 'это', 'для', 'про', 'мне', 'его',
  'ее', 'они', 'она', 'она', 'какой', 'какая', 'какие', 'сколько', 'найти',
  'найди', 'покажи', 'подскажи', 'можно', 'нужно', 'нужен', 'нужна', 'ищу',
  'куплю', 'купить', 'продает', 'продаёт', 'продаю', 'продам', 'продать',
  'прод', 'прода', 'купл', 'покуп', 'цен', 'сто',
  'продавец', 'цена', 'цену', 'стоит', 'стоимость', 'сообщение', 'сообщения',
  'подходящий', 'подходящие', 'объявление', 'объявления', 'чат',
  'скольк', 'как', 'цен', 'почем',
])

const priceIntent = /(?:сколько\s+стоит|по\s+какой\s+цене|какая\s+цена|какую\s+цену|стоимость|цена|цену|цене|почём|почем)/iu
const priceMessage = /(?:\d+\s*(?:₽|руб(?:\.|лей|ля)?|р\b)|(?:цена|цене|стоимость|стоит|рубл|₽))/iu

function normalizedTerms(value) {
  return String(value ?? '')
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е')
    .match(/[a-zа-я0-9]{3,}/g)
    ?.map((word) => word.replace(/(иями|ями|ами|ого|ему|ому|ыми|ими|ая|яя|ое|ее|ые|ие|ый|ий|ой|ую|юю|ов|ев|ей|ам|ям|ах|ях|ом|ем|ы|и|а|я|е|о|у|ю)$/u, ''))
    .filter((word) => word.length >= 3 && !queryStopWords.has(word)) ?? []
}

function sourcesFrom(chunks, question) {
  const terms = new Set(normalizedTerms(question))
  const topicTerms = [...terms].filter((term) => !queryStopWords.has(term))
  const asksForSeller = /кто.{0,30}прода/u.test(question.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е'))
  const tireTerms = ['шин', 'резин', 'покрыш', 'колес']
  const boardGameTerms = ['настол', 'настольн', 'игр', 'boardgame', 'монопол', 'каркассон', 'имаджинариум', 'экивок', 'дженг', 'манчкин', 'скрэббл', 'кодовые']
  const isTireQuery = [...terms].some((term) => tireTerms.some((tireTerm) =>
    term.startsWith(tireTerm) || tireTerm.startsWith(term),
  ))
  const isBoardGameQuery = [...terms].some((term) => boardGameTerms.some((gameTerm) =>
    term.startsWith(gameTerm) || gameTerm.startsWith(term),
  ))
  const sources = new Map()
  for (const chunk of chunks) {
    for (const message of chunk.messages ?? []) {
      const messageTerms = normalizedTerms(message.text)
      const directOffer = /(?:^|[^\p{L}])(?:продам|продаю|продается|продаются|в продаже|отдам|уступлю)(?=$|[^\p{L}])/iu.test(message.text)
      const matchedTerms = topicTerms.filter((queryTerm) =>
        messageTerms.some((term) => {
          const sameTerm = term.startsWith(queryTerm) || queryTerm.startsWith(term)
          const sameTireConcept = isTireQuery
            && tireTerms.some((tireTerm) => term.startsWith(tireTerm) || tireTerm.startsWith(term))
            && tireTerms.some((tireTerm) => queryTerm.startsWith(tireTerm) || tireTerm.startsWith(queryTerm))
          const sameBoardGameConcept = isBoardGameQuery
            && boardGameTerms.some((gameTerm) => term.startsWith(gameTerm) || gameTerm.startsWith(term))
            && boardGameTerms.some((gameTerm) => queryTerm.startsWith(gameTerm) || gameTerm.startsWith(queryTerm))
          return sameTerm || sameTireConcept || sameBoardGameConcept
        }),
      )
      const coverage = topicTerms.length ? matchedTerms.length / topicTerms.length : 0
      const hasTopicMatch = topicTerms.length > 0 && matchedTerms.length > 0
      const isRelevant = hasTopicMatch && coverage >= 0.6
        && (!priceIntent.test(question) || priceMessage.test(message.text) || directOffer)
      if (isRelevant && (!asksForSeller || directOffer) && !sources.has(String(message.id))) {
        sources.set(String(message.id), {
          ...message,
          relevance: coverage * 0.7 + (chunk.score ?? 0) * 0.3,
        })
      }
    }
  }
  return [...sources.values()]
    .sort((a, b) => b.relevance - a.relevance || new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 10)
    .map(({ relevance, ...message }) => message)
}

export async function handleRagRequest(request, response, url) {
  const route = url.pathname.replace(/^\/api\/rag\/?/, '')
  if (route === 'index' && request.method === 'POST') {
    await requireUser(request, true)
    const job = await startIndexJob()
    return sendJson(response, 202, { jobId: job.id, state: await job.getState() })
  }
  if (route === 'status' && request.method === 'GET') {
    await requireUser(request)
    const jobs = await ragQueue.getJobs(['active', 'waiting', 'delayed', 'failed', 'completed'], 0, 4, true)
    return sendJson(response, 200, {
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
    let body
    try { body = JSON.parse((await readBody(request)).toString('utf8')) } catch { throw badRequest('Передайте вопрос в формате JSON.') }
    const question = typeof body.question === 'string' ? body.question.trim() : ''
    if (question.length < 3 || question.length > 1000) throw badRequest('Вопрос должен содержать от 3 до 1000 символов.')
    const [vector] = await embed([question])
    const chunks = await searchChunks(vector, 16)
    const matches = sourcesFrom(chunks, question)
    if (!matches.length) {
      return sendJson(response, 200, {
        matchCount: 0,
        answer: 'Подходящие сообщения не найдены.',
        sources: [],
      })
    }
    const sellers = matches
      .filter((message) => /(?:^|[^\p{L}])(?:продам|продаю|продается|продаются|в продаже|отдам|уступлю)(?=$|[^\p{L}])/iu.test(message.text))
      .map((message) => message.author || 'неизвестный автор')
    const uniqueSellers = [...new Set(sellers)]
    const answer = uniqueSellers.length
      ? `Найдено подходящих сообщений: ${matches.length}. Предложения размещали: ${uniqueSellers.slice(0, 5).join(', ')}${uniqueSellers.length > 5 ? ' и другие' : ''}.`
      : `Найдено подходящих сообщений: ${matches.length}. Ниже приведены сообщения по теме вопроса.`
    return sendJson(response, 200, { matchCount: matches.length, answer, sources: matches.slice(0, 10) })
  }
  return sendJson(response, 404, { message: 'Маршрут RAG не найден.' })
}
