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
  assert.equal(formatAnswer(question, sources, [], summary), summary)
  assert.doesNotMatch(formatAnswer(question, sources, [], summary), /Средняя цена|\[ID|«/)
})

test('сводка не добавляет поясняющие комментарии и среднюю цену', () => {
  const question = 'Сколько стоит диван?'
  const sources = search(question, 'Продаётся диван')
  assert.equal(sources.length, 1)
  const summary = 'Продаётся диван; цена в сообщении не указана.'
  const answer = formatAnswer(question, sources, ['цена'], summary)
  assert.equal(answer, summary)
  assert.doesNotMatch(answer, /Нет подтверждения|Средняя цена/)
  assert.deepEqual(search(question, 'Продам стол 500 ₽'), [])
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

test('длина сводки ограничена 500 символами', () => {
  const result = formatAnswer('', [], [], 'x'.repeat(600))
  assert.equal(result.length, 500)
})

test('условия доставки сохраняются рядом с товаром', () => {
  const result = search('Сколько стоит стол с доставкой?',
    'Продам стол\nЦена 500 ₽\nДоставка бесплатно\n2. Стул 100 ₽')
  assert.equal(result[0].evidenceText, 'Продам стол\nЦена 500 ₽\nДоставка бесплатно')
})

test('пустая сводка получает нейтральное сообщение об ошибке', () => {
  assert.equal(formatAnswer('', [], [], ''), 'Не удалось сформировать краткую сводку.')
})
