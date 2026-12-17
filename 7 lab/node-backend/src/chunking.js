import { maxChunkChars, maxChunkMessages } from './config.js'

export function cleanMessages(messages) {
  return messages
    .filter(({ text }) => typeof text === 'string')
    .map((message) => ({
      ...message,
      text: message.text
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .replace(/\r\n?/g, '\n')
        .replace(/[\t ]{2,}/g, ' ')
        .trim(),
    }))
    .filter(({ text }) => text.length > 0)
}

function renderMessage({ author, date, id, text }) {
  return `[${author}; ${date}; ID ${id}]\n${text}`
}

export function chunkMessages(messages) {
  const chunks = []
  let current = []
  let length = 0

  function flush() {
    if (!current.length) return
    chunks.push({
      id: current.map(({ id }) => id).join('-'),
      text: current.map(renderMessage).join('\n\n'),
      messages: current.map(({ id, author, date, text }) => ({ id, author, date, text })),
      chatId: current[0].chatId,
    })
  }

  for (const message of cleanMessages(messages)) {
    const size = renderMessage(message).length
    if (current.length && (length + 2 + size > maxChunkChars || current.length >= maxChunkMessages)) {
      flush()
      const last = current.at(-1)
      const lastSize = renderMessage(last).length
      // Keep long ads intact but never repeat them in an oversized pair.
      current = lastSize + 2 + size <= maxChunkChars ? [last] : []
      length = current.length ? lastSize : 0
    }
    length += size + (current.length ? 2 : 0)
    current.push(message)
  }
  flush()
  return chunks
}
