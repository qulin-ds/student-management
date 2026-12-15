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

export async function generateAnswer(question, sources) {
  const context = sources.map((message, index) =>
    `Сообщение ${index + 1} (автор: ${message.author || 'неизвестен'}):\n${message.text}`,
  ).join('\n\n---\n\n')
  const result = await ollama('/api/chat', {
    model: llmModel,
    stream: false,
    keep_alive: '15m',
    messages: [
      {
        role: 'system',
        content: 'Отвечай по-русски в 1–2 коротких предложениях и только по сообщениям ниже. Называй автора продавцом только если именно его сообщение прямо предлагает искомый товар к продаже. Не считай вопросы о покупке и ответы в обсуждении предложениями. Не перечисляй посторонние товары. Не выдумывай имена, цены или даты. Если подтверждение полное — дай прямой ответ. Если подтверждение частичное — перечисли только подтверждённые сведения и явно укажи, каких данных в сообщениях не хватает. Если подтверждения нет — скажи: «Подходящее предложение не найдено». Не делай выводов по отсутствующим сведениям. Источники будут показаны отдельно.',
      },
      { role: 'user', content: `Вопрос: ${question}\n\nСообщения-источники:\n${context}` },
    ],
    options: {
      temperature: 0.1,
      num_ctx: 4096,
      num_predict: 256,
    },
  })
  return result.message?.content?.trim() || 'В сообщениях чата подтверждение не найдено.'
}
