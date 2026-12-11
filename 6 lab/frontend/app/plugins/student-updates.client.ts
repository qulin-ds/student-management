import type { CurrentUser } from '~~/shared/types/api'

export default defineNuxtPlugin(() => {
  const { user } = useAuth()
  const api = useApi()
  const students = useStudents()
  let source: EventSource | undefined
  let version: string | undefined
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

  function connect() {
    source?.close()
    source = undefined
    if (disposed || !user.value) return
    source = new EventSource('/api/backend/user/students/events')
    source.addEventListener('students-version', (event) => {
      const currentVersion = (event as MessageEvent<string>).data
      if (currentVersion === version) return
      const initial = version === undefined
      version = currentVersion
      if (initial) students.refreshStudentCache()
      else students.handleStudentUpdate({ type: 'students.invalidated', eventId: currentVersion })
    })
  }

  const stopWatching = watch([() => user.value?.username, () => user.value?.role], () => {
    version = undefined
    students.toast.value = null
    connect()
  }, { immediate: true, flush: 'sync' })
  function cleanup() {
    disposed = true
    clearInterval(sessionTimer)
    stopWatching()
    source?.close()
    source = undefined
  }

  import.meta.hot?.dispose(cleanup)
})
