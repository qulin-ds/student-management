import { embeddingModel, llmModel, ollamaUrl } from './config.js'

async function ollama(path, body) {
  let response
  try {
    response = await fetch(`${ollamaUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180000),
    })
  } catch {
    throw new Error('Ollama недоступна. Запустите сервис и загрузите выбранные модели.')
  }
  if (!response.ok) {
    const detail = await response.text()
    throw new Error(`Ошибка Ollama (${response.status}): ${detail.slice(0, 400)}`)
  }
  return response.json()
}

export async function embed(texts) {
  const result = await ollama('/api/embed', {
    model: embeddingModel,
    input: texts,
    keep_alive: '15m',
  })
  return result.embeddings
}

export async function generateAnswer(question, sources, averagePrice = null) {
  const context = sources.map((message, index) =>
    `Источник ${index + 1} (Telegram ID: ${message.id}; автор: ${message.author || 'неизвестен'}; дата: ${message.date}):\n${message.evidenceText || message.text}`,
  ).join('\n\n---\n\n')
  const result = await ollama('/api/chat', {
    model: llmModel,
    stream: false,
    keep_alive: '15m',
    messages: [
      {
        role: 'system',
        content: `Отвечай по-русски не более чем в двух коротких предложениях и только на вопрос пользователя. Используй только сведения из релевантных фрагментов источников ниже. Если сервер передал среднюю цену, отвечай только средней ценой из этих найденных вариантов и не перечисляй индивидуальные цены. Если пользователь пишет «куплю» или «ищу», дай нейтральный список предложений; не говори от лица покупателя и не повторяй его запрос. Укажи только товар, автора и дату, прямо подтверждённые источниками; не смешивай товары и авторов. Не включай запросы других покупателей и объявления, помеченные как проданные. Не утверждай, что старое объявление всё ещё актуально; учитывай дату источника. Для вопросов о продавце называй автора только если его сообщение предлагает искомый товар. Не переноси сроки, доставку или другие условия из соседнего объявления или другой позиции списка. Не считай подарки, вопросы о покупке, обсуждения и объявления о других товарах предложениями о продаже искомого товара. Не выдумывай имена, цены, сроки, условия или даты. Если для части вопроса нет подтверждения, укажи это прямо. Если релевантного предложения нет, скажи: «Подходящее предложение не найдено». Источники будут показаны отдельно.${averagePrice ? ` Среднее значение уже вычислено сервером по ${averagePrice.count} вариантам: ${averagePrice.value} ₽.` : ''}`,
      },
      { role: 'user', content: `Вопрос: ${question}\n\nСообщения-источники:\n${context}` },
    ],
    options: {
      temperature: 0.1,
      num_ctx: 4096,
      num_predict: 160,
    },
  })
  return result.message?.content?.trim() || 'В сообщениях чата подтверждение не найдено.'
}
