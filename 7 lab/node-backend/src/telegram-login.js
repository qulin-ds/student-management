import { readFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { TelegramClient } from 'teleproto'
import { StringSession } from 'teleproto/sessions'

const apiId = Number(process.env.TELEGRAM_API_ID)
const apiHash = process.env.TELEGRAM_API_HASH
if (!apiId || !apiHash) {
  console.error('Укажите TELEGRAM_API_ID и TELEGRAM_API_HASH в 7 lab/.env перед входом.')
  process.exit(1)
}

const prompt = createInterface({ input: stdin, output: stdout })
const ask = (label) => prompt.question(label)
const client = new TelegramClient(new StringSession(''), apiId, apiHash, { connectionRetries: 5 })
try {
  await client.start({
    phoneNumber: () => ask('Номер телефона Telegram: '),
    password: () => ask('Пароль двухэтапной проверки (если включён): '),
    phoneCode: () => ask('Код из Telegram: '),
    emailAddress: () => ask('Email для подтверждения (если запрошен): '),
    emailVerification: () => ask('Код из почты (если запрошен): '),
    onError: (error) => console.error(error.message),
  })
  const path = new URL('../../.env', import.meta.url)
  const env = await readFile(path, 'utf8')
  const entry = 'TELEGRAM_SESSION=' + client.session.save()
  const updated = /^TELEGRAM_SESSION=/m.test(env)
    ? env.replace(/^TELEGRAM_SESSION=.*$/m, () => entry)
    : env + '\n' + entry + '\n'
  await writeFile(path, updated, { mode: 0o600 })
  console.log('Сессия сохранена в .env. Перезапустите node-backend через docker compose up -d node-backend.')
} finally {
  await client.disconnect().catch(() => {})
  prompt.close()
}
