import { resolveSelection, prepareContext } from '../src/models.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { selectSources, formatAnswer } from '../src/rag-sources.js'
import { chunkMessages } from '../src/chunking.js'

const message = (id, text) => ({ id, text, author: 'Анна', date: '2026-01-01T12:00:00Z', chatId: '42' })
const search = (question, ...texts) => selectSources([{
  score: 0.8,
  messages: texts.map((text, index) => message(index + 1, text)),
}], question)

test('перекрытие чанков сохраняет ID и не дублирует источники', () => {
  const messages = Array.from({ length: 9 }, (_, i) => message(i, 'Продам стол'))
  const chunks = chunkMessages(messages)
  assert.deepEqual(chunks[1].messages.map(({ id }) => id), [7, 8])
  assert.equal(selectSources(chunks, 'Ищу стол').length, 9)
})

test('цена соседнего товара и проданное объявление не попадают в источники', () => {
  const question = 'Кто продаёт кастрюлю и по какой цене?'
  const sources = search(question,
    '#Продам\nКастрюля 1 200 ₽\nЧайник 600 ₽',
    'Куплю кастрюлю',
    'Продано. Кастрюля 300 ₽',
  )
  assert.equal(sources.length, 1)
  assert.equal(sources[0].evidenceText, 'Кастрюля 1 200 ₽')
})

test('краткий ответ отображается отдельно от текста источников', () => {
  const question = 'Кто продаёт настольные игры и по какой цене?'
  const sources = search(question, 'Продаю настольные игры за 300 ₽', 'Продаю настолки за 500 руб.')
  const summary = 'Два предложения: настольная игра за 300 ₽ и настолки за 500 ₽.'
  assert.equal(sources.length, 2)
  const answer = formatAnswer(question, sources, [], summary)
  assert.match(answer, /Найдено сообщений: 2; авторов: 1/)
  assert.match(answer, /от 300 до 500 ₽/)
  assert.doesNotMatch(answer, /Средняя цена|\[ID|Продаю настольные игры/)
})

test('сводка не добавляет поясняющие комментарии и среднюю цену', () => {
  const question = 'Сколько стоит диван?'
  const sources = search(question, 'Продаётся диван')
  assert.equal(sources.length, 1)
  const answer = formatAnswer(question, sources, ['цена'], '1) Продаётся диван.')
  assert.match(answer, /Найдено сообщений: 1; авторов: 1/)
  assert.match(answer, /Цены в сообщениях указаны не везде/)
  assert.doesNotMatch(answer, /Нет подтверждения|Средняя цена/)
  assert.deepEqual(search(question, 'Продам стол 500 ₽'), [])
})

test('перечень объявлений заменяется компактным диапазоном цен', () => {
  const sources = [
    { author: 'Дима', evidenceText: 'Настольная игра за 2500 и Серп за 4900' },
    { author: 'Baraxolka', evidenceText: 'Дюна — 5500 ₽. Цена в озоне и Яндексе от 7000 ₽.' },
    { author: 'Baraxolka', evidenceText: 'Экосистема — 300 ₽.' },
    { author: 'Влад', evidenceText: 'Ты просто космос — 800 рублей; это факт! страны — 50 рублей.' },
  ]
  const repeatedList = '1) Дюна — 5500 ₽.\n2) Экосистема — 300 ₽.\n3) Дюна — 5500 ₽.'
  const answer = formatAnswer('Кто продаёт настольные игры и по какой цене?', sources, [], repeatedList)
  assert.equal(answer, 'Найдено сообщений: 4; авторов: 3. Цены — от 50 до 5 500 ₽. Самая низкая цена — «это факт! страны» (50 ₽); самая высокая — «Дюна» (5 500 ₽).')
  assert.doesNotMatch(answer, /1\)|2\)|Средняя цена/)
})

test('длинное объявление остаётся отдельным, невидимый текст пропускается', () => {
  const chunks = chunkMessages([message(1, '\u200b'), message(2, 'я'.repeat(2400)), message(3, 'Стул')])
  assert.deepEqual(chunks.map(({ id }) => id), ['2', '3'])
})

test('настольная лампа не считается настольной игрой', () => {
  const sources = search('Ищу настольную лампу', 'Продам настольную лампу', 'Продам настольные игры')
  assert.deepEqual(sources.map(({ id }) => id), [1])
})

test('выбор модели дедуплицирует и проверяет номера источников', () => {
  const question = 'Кто продаёт стол с доставкой?'
  const context = prepareContext(search(question, 'Продам стол 500 ₽', 'Продам стол 200 ₽'))
  const result = resolveSelection(context, {
    sources: [2, 2, 99, -1, 0],
    missing: ['доставка', 'Анна отдаёт за 10 ₽'],
  })
  assert.deepEqual(result.sources.map(({ id }) => id), [2])
  assert.deepEqual(result.missing, ['доставка'])
  assert.equal(formatAnswer(question, result.sources, result.missing, '  Стол — 200 ₽.  '), 'Стол — 200 ₽.')
})

test('слишком длинная сводка заменяется компактным ответом', () => {
  const result = formatAnswer('', [{ author: 'Анна', evidenceText: 'Стол — 500 ₽.' }], [], 'x'.repeat(600))
  assert.equal(result, 'Найдено сообщений: 1; авторов: 1. Указанная цена — 500 ₽ за «Стол».')
})

test('условия доставки сохраняются рядом с товаром', () => {
  const result = search('Сколько стоит стол с доставкой?',
    'Продам стол\nЦена 500 ₽\nДоставка бесплатно\n2. Стул 100 ₽')
  assert.equal(result[0].evidenceText, 'Продам стол\nЦена 500 ₽\nДоставка бесплатно')
})

test('пустая сводка получает компактный резервный ответ', () => {
  assert.equal(formatAnswer('', [{ author: 'Анна', evidenceText: 'Стол — 500 ₽.' }], [], ''),
    'Найдено сообщений: 1; авторов: 1. Указанная цена — 500 ₽ за «Стол».')
})
