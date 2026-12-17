const queryStopWords = new Set([
  'кто', 'что', 'где', 'когда', 'есть', 'это', 'для', 'про', 'мне', 'его',
  'ее', 'они', 'она', 'какой', 'какая', 'какие', 'сколько', 'найти',
  'найди', 'покажи', 'подскажи', 'можно', 'нужно', 'нужен', 'нужна', 'ищу',
  'куплю', 'купить', 'продает', 'продаёт', 'продаю', 'продам', 'продать',
  'прод', 'прода', 'купл', 'покуп', 'цен', 'сто',
  'продавец', 'цена', 'цену', 'стоит', 'стоимость', 'сообщение', 'сообщения',
  'подходящий', 'подходящие', 'объявление', 'объявления', 'чат',
  'скольк', 'как', 'почем', 'продают', 'продается', 'продаются', 'какую', 'цены', 'цене',
  'доставка', 'доставкой', 'доставки', 'состояние', 'состоянии', 'наличии', 'сейчас', 'пожалуйста',
])

const priceIntent = /(?:сколько\s+стоит|по\s+какой\s+цене|какая\s+цена|какую\s+цену|стоимость|цена|цену|цене|почём|почем)/iu
const priceMessage = /(?:\d+\s*(?:₽|руб(?:\.|лей|ля)?|р\b)|(?:цена|цене|стоимость|стоит|рубл|₽))/iu
const directSale = /(?:^|[^\p{L}])(?:продам|продаю|прода[её]тся|продаются|в продаже|уступлю)(?=$|[^\p{L}])/iu
const boardGameTerms = ['настол', 'игр', 'boardgame', 'монопол', 'каркассон', 'имаджинариум', 'экивок', 'дженг', 'манчкин', 'скрэббл', 'кодовые', 'дюн']
const buyerIntent = /(?:^|[^\p{L}])(?:куплю|ищу|нужен|нужна|нужно)(?=$|[^\p{L}])/iu

function offerSubject(text) {
  const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const saleLine = lines.find((line) => directSale.test(line) && !/^#?продам[.!:]?$/iu.test(line) && !/^тип сделки\s*:/iu.test(line))
  if (saleLine) return saleLine

  const saleTagIndex = lines.findIndex((line) => /^#?продам[.!:]?$/iu.test(line))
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

function normalizedTerms(value) {
  return String(value ?? '')
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е')
    .match(/[a-zа-я0-9]{3,}/g)
    ?.filter((word) => !queryStopWords.has(word))
    .map((word) => word.replace(/(иями|ями|ами|ого|ему|ому|ыми|ими|ая|яя|ое|ее|ые|ие|ый|ий|ой|ую|юю|ов|ев|ей|ам|ям|ах|ях|ом|ем|ы|и|а|я|е|о|у|ю)$/u, ''))
    .filter((word) => word.length >= 3 && !queryStopWords.has(word)) ?? []
}

export function selectSources(chunks, question) {
  const topicTerms = [...new Set(normalizedTerms(question))]
  const asksForSeller = /кто.{0,30}прода/u.test(question.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е'))
  const tireTerms = ['шин', 'резин', 'покрыш', 'колес']
  const isTireQuery = topicTerms.some((term) => tireTerms.some((tireTerm) =>
    term.startsWith(tireTerm) || tireTerm.startsWith(term),
  ))
  const isBoardGameQuery = hasBoardGameContext(topicTerms)
  const needsSellerOffer = asksForSeller || buyerIntent.test(question) || priceIntent.test(question)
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
      const nextLine = lines[index + 1] ?? ''
      if (/^(?:цена|стоимость|[0-9][0-9 ]*\s*(?:₽|руб))/iu.test(nextLine)) selected.add(index + 1)
      if (/достав|состоян|самовывоз|размер/iu.test(question)) {
        for (let next = index + 1; next < lines.length; next += 1) {
          if (!/^(?:цена|стоимость|достав|самовывоз|состоян|размер)/iu.test(lines[next])) break
          selected.add(next)
        }
      }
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
      const messageTerms = normalizedTerms(message.text)
      const hasDirectSale = directSale.test(message.text)
      const sourceIsBuyerRequest = buyerIntent.test(message.text)
      const isSellerOffer = !sourceIsBuyerRequest && (hasDirectSale || priceMessage.test(message.text))
      const hasGameContext = isBoardGameQuery && hasBoardGameContext(messageTerms)
      const matchedTerms = topicTerms.filter((queryTerm) =>
        messageTerms.some((term) => sameTopic(term, queryTerm)
          && (!isBoardGameQuery || !isBoardGameTerm(queryTerm) || hasGameContext)),
      )
      const coverage = topicTerms.length ? matchedTerms.length / topicTerms.length : 0
      const hasTopicMatch = topicTerms.length > 0 && matchedTerms.length > 0
      const isRelevant = hasTopicMatch && coverage >= 0.6
      if (isRelevant && (!needsSellerOffer || isSellerOffer && !isMarkedSold(message.text))) {
        const relevance = coverage * 0.7 + (chunk.score ?? 0) * 0.3
        const existing = sources.get(String(message.id))
        if (!existing || relevance > existing.relevance) {
          const evidenceText = extractEvidence(message.text)
          sources.set(String(message.id), {
            ...message,
            relevance,
            evidenceText,
          })
        }
      }
    }
  }
  return [...sources.values()]
    .sort((a, b) => b.relevance - a.relevance || new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 10)
    .map(({ relevance, ...message }) => message)
}

function pricedItems(sources) {
  const result = []
  const explicitPattern = /(\d+(?:[ \u00a0]\d{3})*(?:[.,]\d+)?)\s*(?:₽|руб(?:\.|лей|ля|ль)?|[рp]\.?)(?=$|[^\p{L}])/giu
  const barePattern = /\b(\d{3,6})(?=\s*(?:$|\d+[.)]))/gu

  for (const source of sources) {
    const text = String(source.evidenceText || source.text || '')
      .replace(/(?:цена|стоимость)\s+(?:в|на)\s+(?:озоне|яндексе)[^.!?\n]*/giu, '')
    for (const line of text.split(/\r?\n/)) {
      const segments = line.split(/(?=\s+\d+[.)]\s+)/u).flatMap((part) => part.split(/;\s*/u))
      for (let segment of segments) {
        const numbered = /^\s*\d+[.)]\s*/u.test(segment)
        segment = segment.replace(/^\s*\d+[.)]\s*/u, '').trim()
        explicitPattern.lastIndex = 0
        const matches = [...segment.matchAll(explicitPattern)]
        const found = matches.length
          ? matches.map((match) => ({ match, value: Number(match[1].replace(/[ \u00a0]/g, '').replace(',', '.')) }))
          : numbered
            ? [...segment.matchAll(barePattern)].map((match) => ({ match, value: Number(match[1]) }))
            : []
        for (const { match, value } of found) {
          if (!Number.isFinite(value) || value <= 0) continue
          let name = segment.slice(0, match.index)
            .replace(/^(?:(?:продаю|продаётся|продается|продаются|продам)\s+)?(?:настолки|настольные игры|настольную игру|настольная игра)\s*[:.]?\s*/iu, '')
            .replace(/^(?:продаю|продаётся|продается|продаются|продам)\s*[:.]?\s*/iu, '')
            .replace(/\s+за$/iu, '')
            .replace(/[\s:—–-]+$/u, '')
            .trim()
          if (name.length > 80) name = name.slice(-80).trim()
          result.push({ name, value })
        }
      }
    }
  }
  return result
}

function compactOverview(sources) {
  if (!sources.length) return 'Нет выбранных сообщений для сводки.'
  const authors = new Set(sources.map(({ author }) => String(author ?? '').trim()).filter(Boolean))
  const items = pricedItems(sources).sort((a, b) => a.value - b.value)
  const sentences = [`Найдено сообщений: ${sources.length}; авторов: ${authors.size}.`]
  if (items.length) {
    const format = (value) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value)
    const cheapest = items[0]
    const mostExpensive = items.at(-1)
    if (cheapest.value === mostExpensive.value) {
      sentences.push(`Указанная цена — ${format(cheapest.value)} ₽${cheapest.name ? ` за «${cheapest.name}»` : ''}.`)
    } else {
      const labels = cheapest.name && mostExpensive.name
        ? ` Самая низкая цена — «${cheapest.name}» (${format(cheapest.value)} ₽); самая высокая — «${mostExpensive.name}» (${format(mostExpensive.value)} ₽).`
        : ''
      sentences.push(`Цены — от ${format(cheapest.value)} до ${format(mostExpensive.value)} ₽.${labels}`)
    }
  } else {
    sentences.push('Цены в сообщениях указаны не везде.')
  }
  return sentences.join(' ')
}

const asksPrice = (question) => /(?:сколько\s+стоит|по\s+какой\s+цене|какая\s+цена|какую\s+цену|цена|цену|цене|почём|почем)/iu.test(question)

export function formatAnswer(question, sources, _missing = [], summary = '') {
  if (asksPrice(question)) return compactOverview(sources)
  const text = String(summary).trim()
  const lines = text.split(/\r?\n/).filter(Boolean)
  const isEnumeration = /(?:^|\s)\d+[.)]\s|(?:^|\n)\s*[-*•]\s/u.test(text)
  if (text && text.length <= 250 && lines.length <= 2 && !isEnumeration) return text
  return compactOverview(sources)
}
