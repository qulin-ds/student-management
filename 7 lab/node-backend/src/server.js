import { createServer } from 'node:http'
import { port } from './config.js'
import { attachRealtime } from './realtime.js'
import { handleRequest } from './routes.js'
import { closeJobs, scheduleTelegramSync } from './jobs.js'
import { closeTelegram } from './telegram.js'

export const server = createServer(handleRequest)
attachRealtime(server)
server.listen(port, '0.0.0.0')
scheduleTelegramSync().catch((error) => console.error(`Не удалось запланировать синхронизацию Telegram: ${error.message}`))

async function shutdown() {
  server.close()
  await Promise.allSettled([closeJobs(), closeTelegram()])
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
