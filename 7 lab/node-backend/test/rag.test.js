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

test('Перекрытие сохраняет ID и не дублирует источники', () => {
  const messages = Array.from({ length: 9 }, (_, i) => message(i, 'Продам стол'))
  const chunks = chunkMessages(messages)
  assert.deepEqual(chunks[1].messages.map(({ id }) => id), [7, 8])
  assert.equal(selectSources(chunks, 'Ищу стол').length, 9)
})

test('Цена соседнего товара не попадает в ответ', () => {
  const question = 'Кто продаёт кастрюлю и по какой цене?'
  const sources = search(question, '#Продам\nКастрюля 1 200 ₽\nЧайник 600 ₽', 'Куплю кастрюлю', 'Продано. Кастрюля 300 ₽')
  assert.equal(sources.length, 1)
  assert.equal(formatAnswer(question, sources), 'Анна [ID 1] — «Кастрюля 1 200 ₽»')
})

test('Средняя цена дополняет ответ о продавце', () => {
  const question = 'Кто продаёт настольные игры и по какой цене?'
  const sources = search(question, 'Продам настольные игры за 300 ₽', 'Продам настолки за 500 руб.')
  assert.equal(sources.length, 2)
  assert.match(formatAnswer(question, sources), /^Анна.*400 ₽/s)
})

test('Есть объявление без цены и нет совпадения по другому товару', () => {
  const question = 'Сколько стоит диван?'
  const sources = search(question, 'Продаётся диван')
  assert.equal(sources.length, 1)
  assert.match(formatAnswer(question, sources), /Нет подтверждения.*цена/)
  assert.deepEqual(search(question, 'Продам стол 500 ₽'), [])
})

test('Длинное объявление остаётся отдельным, невидимый текст пропускается', () => {
  const chunks = chunkMessages([message(1, '\u200b'), message(2, 'я'.repeat(2400)), message(3, 'Стул')])
  assert.deepEqual(chunks.map(({ id }) => id), ['2', '3'])
})

test('Настольная лампа не считается настольной игрой', () => {
  const sources = search('Ищу настольную лампу', 'Продам настольную лампу', 'Продам настольные игры')
  assert.deepEqual(sources.map(({ id }) => id), [1])
})

test('Модель не может подставить чужую цену, ID или повтор источника', () => {
  const question = 'Кто продаёт стол с доставкой?'
  const context = prepareContext(search(question, 'Продам стол 500 ₽', 'Продам стол 200 ₽'))
  const { sources, missing } = resolveSelection(context, {
    sources: [2, 2, 99, -1, 0],
    missing: ['доставка', 'Анна отдаёт за 10 ₽'],
  })
  assert.equal(sources.length, 1)
  assert.equal(formatAnswer(question, sources, missing),
    'Анна [ID 2] — «Продам стол 200 ₽»\nНет подтверждения по следующим пунктам: доставка.')
})

test('Условия доставки сохраняются рядом с товаром', () => {
  const result = search('Сколько стоит стол с доставкой?', 'Продам стол\nЦена 500 ₽\nДоставка бесплатно\n2. Стул 100 ₽')
  assert.equal(result[0].evidenceText, 'Продам стол\nЦена 500 ₽\nДоставка бесплатно')
})

test('Стоимость доставки не влияет на среднюю цену товара', () => {
  const question = 'Сколько стоит стол с доставкой?'
  const result = search(question, 'Продам стол 500 ₽\nДоставка 100 ₽', 'Продам стол 700 ₽')
  assert.match(formatAnswer(question, result), /по 2 найденным вариантам: 600 ₽/)
})
