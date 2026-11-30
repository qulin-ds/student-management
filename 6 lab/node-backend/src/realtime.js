import { WebSocketServer } from 'ws'
import { currentUser, requireUser } from './http.js'

export const clients = new Set()

export function broadcast(event) {
  const message = JSON.stringify(event)
  for (const socket of clients) {
    if (socket.readyState === 1) socket.send(message)
  }
}

export function attachRealtime(server) {
  const webSockets = new WebSocketServer({ noServer: true, maxPayload: 1024 })

  server.on('upgrade', async (request, socket, head) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost')
      const origin = request.headers.origin
      const host = request.headers.host
      if (url.pathname !== '/ws' || !origin || new URL(origin).host !== host) {
        throw new Error('Недопустимый источник соединения.')
      }
      const { token } = await requireUser(request)
      webSockets.handleUpgrade(request, socket, head, (client) => {
        clients.add(client)
        client.accessToken = token
        client.isAlive = true
        client.on('pong', () => {
          client.isAlive = true
        })
        client.on('close', () => clients.delete(client))
        client.on('error', () => clients.delete(client))
        client.send(JSON.stringify({ type: 'connection.ready' }))
      })
    } catch {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      socket.destroy()
    }
  })

  setInterval(() => {
    for (const client of clients) {
      if (!client.isAlive) {
        client.terminate()
        clients.delete(client)
        continue
      }
      client.isAlive = false
      client.ping()
      currentUser(client.accessToken).catch(() => {
        client.terminate()
        clients.delete(client)
      })
    }
  }, 30000).unref()
}
