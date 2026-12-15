import { TelegramClient } from 'teleproto'
import { StringSession } from 'teleproto/sessions'
import {
  telegramApiHash,
  telegramApiId,
  telegramChat,
  telegramSession,
} from './config.js'

let clientPromise

async function getClient() {
  if (!telegramApiId || !telegramApiHash || !telegramSession) {
    throw new Error('Настройте TELEGRAM_API_ID, TELEGRAM_API_HASH и TELEGRAM_SESSION в файле .env.')
  }
  if (!clientPromise) {
    clientPromise = (async () => {
      const client = new TelegramClient(new StringSession(telegramSession), telegramApiId, telegramApiHash, {
        connectionRetries: 5,
        useWSS: false,
      })
      await client.connect()
      if (!await client.checkAuthorization()) {
        throw new Error('Сессия Telegram истекла. Повторно выполните npm run telegram:login.')
      }
      return client
    })().catch((error) => {
      clientPromise = undefined
      throw error
    })
  }
  return clientPromise
}

function normalizedTitle(value) {
  return value.toLocaleLowerCase('ru-RU').replace(/[^\p{L}\p{N}]+/gu, '')
}

async function getChat(client) {
  if (/^-?\d+$/.test(telegramChat)) return client.getEntity(Number(telegramChat))
  if (telegramChat.startsWith('@')) return client.getEntity(telegramChat)
  const expected = normalizedTitle(telegramChat)
  for await (const dialog of client.iterDialogs({})) {
    if (normalizedTitle(dialog.title ?? '') === expected) return dialog.entity
  }
  throw new Error(`Чат «${telegramChat}» не найден среди чатов авторизованного аккаунта. Убедитесь, что аккаунт вступил в группу.`)
}

export async function* getMessages({ afterId = 0, onProgress = () => {} } = {}) {
  const client = await getClient()
  const entity = await getChat(client)
  let processed = 0
  for await (const message of client.iterMessages(entity, { reverse: true, minId: afterId })) {
    if (!message.id || message.id <= afterId) continue
    const sender = await message.getSender().catch(() => null)
    const author = sender
      ? [sender.firstName, sender.lastName].filter(Boolean).join(' ') || sender.title || sender.username || 'Неизвестный автор'
      : 'Неизвестный автор'
    yield {
      id: Number(message.id),
      text: (message.message ?? '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\r\n?/g, '\n').trim(),
      author,
      date: new Date(Number(message.date) * 1000).toISOString(),
      chatId: String(entity.id),
    }
    processed += 1
    if (processed % 100 === 0) onProgress(processed)
  }
}

export async function closeTelegram() {
  const client = await clientPromise?.catch(() => null)
  if (client) await client.disconnect()
  clientPromise = undefined
}
