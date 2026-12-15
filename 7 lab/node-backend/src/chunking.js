import { maxChunkChars, maxChunkMessages } from './config.js'

export function cleanMessages(messages) {
  return messages
    .filter((message) => typeof message.text === 'string' && message.text.trim())
    .map((message) => ({
      ...message,
      text: message.text
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .replace(/\r\n?/g, '\n')
        .replace(/[\t ]{2,}/g, ' ')
        .trim(),
    }))
}

export function chunkMessages(messages) {
  const cleaned = cleanMessages(messages)
  const chunks = []
  let current = []
  let length = 0
  const flush = () => {
    if (!current.length) return
    const sources = current.map(({ id, author, date, text }) => ({ id, author, date, text }))
    chunks.push({
      id: sources.map((message) => message.id).join('-'),
      text: sources.map((message) => `[${message.author}; ${message.date}; ID ${message.id}]\n${message.text}`).join('\n\n'),
      messages: sources,
      chatId: current[0].chatId,
    })
  }
  for (const message of cleaned) {
    const renderedLength = message.text.length + message.author.length + 64
    if (current.length && (length + renderedLength > maxChunkChars || current.length >= maxChunkMessages)) {
      const overlap = current.at(-1)
      flush()
      current = overlap ? [overlap] : []
      length = overlap ? overlap.text.length + overlap.author.length + 64 : 0
    }
    current.push(message)
    length += renderedLength
  }
  flush()
  return chunks
}
