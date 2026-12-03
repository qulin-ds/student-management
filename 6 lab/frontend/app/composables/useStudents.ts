import type {
  DataResponse,
  PageResponse,
  StudentDto,
  StudentSearchRequest,
} from '~~/shared/types/api'
import { studentFilters } from '~~/shared/utils/student-filters'

export interface StudentChangedEvent {
  type: 'student.changed'
  eventId: string
  occurredAt: string
  actor: string
  action: 'created' | 'updated' | 'deleted'
  previous: StudentDto | null
  student: StudentDto
}

export type StudentUpdate = StudentChangedEvent
  | { type: 'students.invalidated'; eventId: string }
  | { type: 'students.imported'; eventId: string; created: number; updated: number }

export interface StudentToast {
  id: string
  message: string
}

let toastTimer: ReturnType<typeof setTimeout> | undefined

export function useStudents() {
  const { user } = useAuth()
  const api = useApi()
  const app = useNuxtApp()
  const studentCacheFetchedAt = useState<Record<string, number>>(
    'students:cache-fetched-at',
    () => ({}),
  )
  const appliedEventIds = useState<string[]>(
    'students:applied-event-ids',
    () => [],
  )
  const auditRevision = useState('students:audit-revision', () => 0)
  const toast = useState<StudentToast | null>('students:toast', () => null)

  function listKey(filters: StudentSearchRequest) {
    const username = user.value?.username ?? 'guest'
    const filterKey = JSON.stringify(studentFilters(filters))

    return `students:${username}:list:${filterKey}`
  }

  function detailKey(isu: number) {
    return `students:${user.value?.username ?? 'guest'}:detail:${isu}`
  }

  function refreshStudentCache() {
    const keys = Object.keys(studentCacheFetchedAt.value)
    for (const key of keys) studentCacheFetchedAt.value[key] = 0
    auditRevision.value++
    if (keys.length) void app.runWithContext(() => refreshNuxtData(keys))
  }

  function handleStudentUpdate(change: StudentUpdate) {
    if (!user.value || appliedEventIds.value.includes(change.eventId)) return
    appliedEventIds.value = [...appliedEventIds.value.slice(-511), change.eventId]
    refreshStudentCache()
    let message = 'Список студентов обновлён'
    if (user.value.role === 'ADMIN') {
      if (change.type === 'students.imported') {
        message = `Импорт CSV: добавлено ${change.created}, обновлено ${change.updated}`
      } else if (change.type === 'student.changed') {
        const name = change.student.name
        message = change.action === 'created' ? `Добавлен студент ${name}`
          : change.action === 'deleted' ? `${change.previous?.name ?? name} — запись удалена`
          : `${name} — данные обновлены`
      }
    }
    toast.value = { id: change.eventId, message }
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => { toast.value = null }, 4000)
  }

  async function remove(isu: number) {
    const response = await api<{ event: StudentChangedEvent }>(
      `/admin/students/${isu}`,
      { method: 'DELETE' },
    )
    handleStudentUpdate(response.event)
  }

  function cached<T>(
    key: string,
    app: ReturnType<typeof useNuxtApp>,
    cause: string,
  ): T | undefined {
    if (cause.startsWith('refresh:')) {
      return undefined
    }

    if (
      app.isHydrating ||
      Date.now() - (studentCacheFetchedAt.value[key] ?? 0) < 30_000
    ) {
      return app.payload.data[key] as T | undefined
    }

    return undefined
  }

  return {
    api,
    studentCacheFetchedAt,
    listKey,
    detailKey,
    handleStudentUpdate,
    refreshStudentCache,
    auditRevision,
    toast,
    remove,
    cached,
  }
}

export function useStudentList(
  filters: MaybeRefOrGetter<StudentSearchRequest>,
) {
  const service = useStudents()
  const key = computed(() => service.listKey(toValue(filters)))

  return useAsyncData(
    key,
    async (_app, { signal }) => {
      const currentKey = key.value
      service.studentCacheFetchedAt.value[currentKey] ??= 0
      const result = await service.api<PageResponse<StudentDto>>(
        '/user/students/search',
        {
          method: 'POST',
          body: studentFilters(toValue(filters)),
          signal,
        },
      )

      signal.throwIfAborted()
      service.studentCacheFetchedAt.value[currentKey] = Date.now()
      return result
    },
    {
      deep: false,
      getCachedData: (key, app, context) =>
        service.cached<PageResponse<StudentDto>>(
          key,
          app,
          context.cause,
        ),
    },
  )
}

export function useStudentCard(isu: MaybeRefOrGetter<number>) {
  const service = useStudents()
  const key = computed(() => service.detailKey(toValue(isu)))

  return useAsyncData(
    key,
    async (_app, { signal }) => {
      const currentKey = key.value
      service.studentCacheFetchedAt.value[currentKey] ??= 0
      const result = await service.api<DataResponse<StudentDto>>(
        `/user/students/${toValue(isu)}`,
        { signal },
      )

      signal.throwIfAborted()
      service.studentCacheFetchedAt.value[currentKey] = Date.now()
      return result.data
    },
    {
      deep: false,
      getCachedData: (key, app, context) =>
        service.cached<StudentDto>(key, app, context.cause),
    },
  )
}
