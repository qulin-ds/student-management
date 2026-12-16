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
const explicitPricePattern = /(\d[\d\s]*(?:[.,]\d+)?)\s*(?:₽|руб(?:\.|лей|ля|ль)?|[рp]\.?)(?=$|[^\p{L}])/giu
const directSale = /(?:^|[^\p{L}])(?:продам|продаю|продается|продаются|в продаже|уступлю)(?=$|[^\p{L}])/iu
const boardGameTerms = ['настол', 'игр', 'boardgame', 'монопол', 'каркассон', 'имаджинариум', 'экивок', 'дженг', 'манчкин', 'скрэббл', 'кодовые', 'дюн']
const buyerIntent = /(?:^|[^\p{L}])(?:куплю|ищу|нужен|нужна|нужно)(?=$|[^\p{L}])/iu

function offerSubject(text) {
  const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const saleLine = lines.find((line) => directSale.test(line) && !/^тип сделки\s*:/iu.test(line))
  if (saleLine) return saleLine

  const saleTagIndex = lines.findIndex((line) => /#продам\b/iu.test(line))
  if (saleTagIndex < 0) return lines[0] ?? ''

  return lines.slice(saleTagIndex + 1).find((line) => !/^(?:контакт|тип сделки|цена|стоимость|id)\s*:/iu.test(line)) ?? ''
}

function isBoardGameTerm(term) {
  return term === 'игр'
    || term.startsWith('настол')
    || boardGameTerms.some((gameTerm) => !['настол', 'игр'].includes(gameTerm) && term.startsWith(gameTerm))
}

function hasBoardGameContext(terms) {
  return terms.some((term) => term.startsWith('настолк'))
    || terms.includes('настольн') && terms.includes('игр')
    || boardGameTerms.some((gameTerm) => !['настол', 'игр'].includes(gameTerm) && terms.some((term) => term.startsWith(gameTerm)))
}

function isMarkedSold(text) {
  const opening = String(text ?? '').split(/\r?\n/).slice(0, 2).join(' ')
  return /(?:^|[^\p{L}])#?продано(?=$|[^\p{L}])/iu.test(opening)
}

function pricesFromEvidence(text) {
  const prices = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    explicitPricePattern.lastIndex = 0
    for (const match of line.matchAll(explicitPricePattern)) {
      const value = Number(match[1].replace(/\s/g, '').replace(',', '.'))
      if (Number.isFinite(value) && value > 0) prices.push(value)
    }
  }
  return prices
}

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
  const isTireQuery = [...terms].some((term) => tireTerms.some((tireTerm) =>
    term.startsWith(tireTerm) || tireTerm.startsWith(term),
  ))
  const isBoardGameQuery = [...terms].some(isBoardGameTerm)
  const sameTopic = (term, queryTerm) => {
    const sameTerm = term.startsWith(queryTerm) || queryTerm.startsWith(term)
    const sameTireConcept = isTireQuery
      && tireTerms.some((tireTerm) => term.startsWith(tireTerm) || tireTerm.startsWith(term))
      && tireTerms.some((tireTerm) => queryTerm.startsWith(tireTerm) || tireTerm.startsWith(queryTerm))
    const sameBoardGameConcept = isBoardGameQuery
      && hasBoardGameContext([term])
      && isBoardGameTerm(queryTerm)
    return sameTerm || sameTireConcept || sameBoardGameConcept
  }
  const extractEvidence = (text) => {
    const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    const selected = new Set()
    for (let index = 0; index < lines.length; index += 1) {
      const lineTerms = normalizedTerms(lines[index])
      if (!topicTerms.some((queryTerm) => lineTerms.some((term) => sameTopic(term, queryTerm)))) continue
      selected.add(index)
      if (lines[index + 1] && priceMessage.test(lines[index + 1])) selected.add(index + 1)
      if (isBoardGameQuery && hasBoardGameContext(lineTerms)) {
        for (let next = index + 1; next < lines.length && selected.size < 8; next += 1) {
          if (!/^\s*(?:\d+[.)]|[•*-])/u.test(lines[next])) break
          selected.add(next)
        }
      }
    }
    return [...selected].sort((a, b) => a - b).map((index) => lines[index]).join('\n') || offerSubject(text)
  }
  const sources = new Map()
  for (const chunk of chunks) {
    for (const message of chunk.messages ?? []) {
      const subject = offerSubject(message.text)
      const messageTerms = normalizedTerms(subject)
      const hasDirectSale = directSale.test(message.text) || /#продам\b/iu.test(message.text)
      const sourceIsBuyerRequest = buyerIntent.test(message.text)
      const isSellerOffer = !sourceIsBuyerRequest && (hasDirectSale || priceMessage.test(message.text))
      const needsSellerOffer = asksForSeller || buyerIntent.test(question)
      const hasGameContext = isBoardGameQuery && hasBoardGameContext(messageTerms)
      const matchedTerms = topicTerms.filter((queryTerm) =>
        messageTerms.some((term) => sameTopic(term, queryTerm)
          && (!isBoardGameQuery || !isBoardGameTerm(queryTerm) || hasGameContext)),
      )
      const coverage = topicTerms.length ? matchedTerms.length / topicTerms.length : 0
      const hasTopicMatch = topicTerms.length > 0 && matchedTerms.length > 0
      const isRelevant = hasTopicMatch && coverage >= 0.6
        && (!priceIntent.test(question) || priceMessage.test(message.text) || hasDirectSale)
      if (isRelevant && (!needsSellerOffer || isSellerOffer && !isMarkedSold(message.text))) {
        const relevance = coverage * 0.7 + (chunk.score ?? 0) * 0.3
        const existing = sources.get(String(message.id))
        if (!existing || relevance > existing.relevance) {
          const evidenceText = extractEvidence(message.text)
          sources.set(String(message.id), {
            ...message,
            relevance,
            evidenceText,
            priceValues: pricesFromEvidence(evidenceText),
          })
        }
      }
    }
  }
  return [...sources.values()]
    .sort((a, b) => b.relevance - a.relevance || new Date(b.date).getTime() - new Date(a.date).getTime())
    .map(({ relevance, evidenceText, ...message }) => ({ ...message, evidenceText }))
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
    const priceValues = matches.flatMap((message) => message.priceValues ?? [])
    const averagePrice = priceValues.length
      ? priceValues.reduce((sum, value) => sum + value, 0) / priceValues.length
      : null
    const priceQuestion = priceIntent.test(question) || buyerIntent.test(question)
    const formattedAverage = averagePrice == null
      ? null
      : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(averagePrice)
    const answer = await generateAnswer(question, matches.slice(0, 10), formattedAverage
      ? { value: formattedAverage, count: priceValues.length }
      : null)
    const finalAnswer = priceQuestion
      ? formattedAverage
        ? `Средняя цена по ${priceValues.length} найденным вариантам: ${formattedAverage} ₽.`
        : 'Среднюю цену определить не удалось: в найденных сообщениях цена не указана.'
      : answer
    const sources = matches.map(({ evidenceText, priceValues: _priceValues, ...message }) => message)
    return sendJson(response, 200, {
      matchCount: matches.length,
      answer: finalAnswer,
      sources,
    })
  }
  return sendJson(response, 404, { message: 'Маршрут RAG не найден.' })
}
