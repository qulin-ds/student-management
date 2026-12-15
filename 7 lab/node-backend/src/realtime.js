import { WebSocketServer } from 'ws'
import { currentUser, requireUser } from './http.js'

const clients = new Set()

export function notifyStudentSubscribers(adminEvent) {
  const adminMessage = JSON.stringify(adminEvent)
  const userMessage = JSON.stringify({ type: 'students.invalidated', eventId: adminEvent.eventId })
  for (const client of clients) {
    if (client.readyState === 1) client.send(client.role === 'ADMIN' ? adminMessage : userMessage)
  }
}

export function notifyRagSubscribers(event) {
  const message = JSON.stringify(event)
  for (const client of clients) {
    if (client.readyState === 1) client.send(message)
  }
}

export function attachRealtime(server) {
  const webSockets = new WebSocketServer({ noServer: true, maxPayload: 1024 })

  server.on('upgrade', async (request, socket, head) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost')
      const origin = request.headers.origin
      const host = request.headers.host
      if (url.pathname !== '/ws' || !origin || origin !== `${request.headers['x-forwarded-proto'] ?? 'http'}://${host}`) {
        throw new Error('Недопустимый источник соединения.')
      }
      const { user, token } = await requireUser(request)
      webSockets.handleUpgrade(request, socket, head, (client) => {
        client.role = user.role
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
      currentUser(client.accessToken).then(user => {
        if (user.role !== client.role) client.terminate()
      }).catch(() => {
        client.terminate()
        clients.delete(client)
      })
    }
  }, 30000).unref()
}
