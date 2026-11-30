import type { CurrentUser } from '~~/shared/types/api'
import type { StudentChangedEvent } from '~/composables/useStudents'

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

    try {
      user.value = await api<CurrentUser>('/auth/me')
    } catch {
      user.value = null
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
    socket.addEventListener('open', () => {
      reconnectDelay = 1000
    })
    socket.addEventListener('message', (event) => {
      try {
        const message = JSON.parse(String(event.data)) as StudentChangedEvent
        if (message.type === 'student.changed' && message.eventId && message.student) {
          students.applyStudentChange(message)
        }
      } catch {
        return
      }
    })
    socket.addEventListener('close', scheduleReconnect, { once: true })
    socket.addEventListener('error', () => socket?.close(), { once: true })
  }

  function scheduleReconnect() {
    if (disposed || !user.value) return
    reconnectTimer = setTimeout(connect, reconnectDelay)
    reconnectDelay = Math.min(reconnectDelay * 2, 30_000)
  }

  const stopWatching = watch(() => user.value?.role, connect, { immediate: true })
  function cleanup() {
    disposed = true
    clearInterval(sessionTimer)
    stopWatching()
    disconnect()
  }

  window.addEventListener('beforeunload', cleanup, { once: true })
})
