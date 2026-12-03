import type { CurrentUser } from '~~/shared/types/api'
import type { StudentUpdate } from '~/composables/useStudents'

export default defineNuxtPlugin(() => {
  const { user } = useAuth()
  const api = useApi()
  const students = useStudents()
  let socket: WebSocket | undefined
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let reconnectDelay = 1000
  let disposed = false
  const sessionTimer = setInterval(async () => {
    if (!user.value) {
      return
    }

    const session = user.value
    try {
      const profile = await api<CurrentUser>('/auth/me')
      if (user.value === session) user.value = profile
    } catch {
      return
    }
  }, 8 * 60 * 1000)

  function disconnect() {
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
    socket?.close()
    socket = undefined
  }

  function connect() {
    disconnect()
    if (disposed || !user.value) return
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    socket = new WebSocket(`${protocol}//${window.location.host}/ws`)
    const subscription = socket
    socket.addEventListener('open', () => {
      reconnectDelay = 1000
    })
    socket.addEventListener('message', (event) => {
      if (socket !== subscription) return
      try {
        const message = JSON.parse(String(event.data)) as StudentUpdate | { type: 'connection.ready' }
        if (message.type === 'connection.ready') {
          students.refreshStudentCache()
        } else if (message.eventId) {
          students.handleStudentUpdate(message)
        }
      } catch {
        return
      }
    })
    socket.addEventListener('close', () => { if (socket === subscription) scheduleReconnect() }, { once: true })
    socket.addEventListener('error', () => subscription.close(), { once: true })
  }

  function scheduleReconnect() {
    if (disposed || !user.value) return
    reconnectTimer = setTimeout(connect, reconnectDelay)
    reconnectDelay = Math.min(reconnectDelay * 2, 30_000)
  }

  const stopWatching = watch([() => user.value?.username, () => user.value?.role], () => {
    students.toast.value = null
    connect()
  }, { immediate: true, flush: 'sync' })
  function cleanup() {
    disposed = true
    clearInterval(sessionTimer)
    stopWatching()
    disconnect()
  }

  import.meta.hot?.dispose(cleanup)
})
