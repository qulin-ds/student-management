import type {
  DataResponse,
  PageResponse,
  StudentDto,
  StudentSearchRequest,
  StudentSort,
} from '~~/shared/types/api'
import { studentFilters } from '~~/shared/utils/student-filters'

export interface StudentChangedEvent {
  type: 'student.changed'
  eventId: string
  occurredAt: string
  actor: string
  action: 'created' | 'updated' | 'deleted' | 'rewrite'
  previous: StudentDto | null
  student: StudentDto
}

export interface StudentToast {
  id: string
  message: string
}

let toastTimer: ReturnType<typeof setTimeout> | undefined

export function useStudents() {
  const { user } = useAuth()
  const api = useApi()
  const app = useNuxtApp()
  const times = useState<Record<string, number>>(
    'students:times',
    () => ({}),
  )
  const appliedEventIds = useState<string[]>(
    'students:applied-event-ids',
    () => [],
  )
  const recentChanges = useState<StudentChangedEvent[]>(
    'students:realtime-events',
    () => [],
  )
  const toast = useState<StudentToast | null>('students:toast', () => null)

  function listKey(filters: StudentSearchRequest) {
    const username = user.value?.username ?? 'guest'
    const filterKey = JSON.stringify(studentFilters(filters))

    return `students:${username}:list:${filterKey}`
  }

  function detailKey(isu: number) {
    return `students:${user.value?.username ?? 'guest'}:detail:${isu}`
  }

  function applyStudentChange(change: StudentChangedEvent) {
    if (appliedEventIds.value.includes(change.eventId)) return

    appliedEventIds.value = [...appliedEventIds.value.slice(-99), change.eventId]
    recentChanges.value = [
      change,
      ...recentChanges.value.filter((event) => event.eventId !== change.eventId),
    ].slice(0, 100)
    const student = change.student
    const isu = Number(student.ISU)

    const person = `${student.name} (ИСУ ${isu})`
    if (change.action === 'created') {
      toast.value = { id: change.eventId, message: `Добавлен студент: ${person}.` }
    } else if (change.action === 'deleted') {
      const deleted = change.previous ?? student
      toast.value = {
        id: change.eventId,
        message: `Удалён студент: ${deleted.name} (ИСУ ${isu}).`,
      }
    } else {
      const previous = change.previous
      const labels: Partial<Record<keyof StudentDto, string>> = {
        name: 'ФИО', group: 'группа', dormitory: 'общежитие', room: 'комната',
        checkin_date: 'дата заселения', is_foreign: 'статус иностранного студента', note: 'заметка',
      }
      const changed = previous
        ? (Object.keys(labels) as Array<keyof StudentDto>)
          .filter((field) => previous[field] !== student[field])
          .map((field) => labels[field])
          .filter((label): label is string => Boolean(label))
        : []
      toast.value = {
        id: change.eventId,
        message: changed.length
          ? `Изменён студент ${person}: ${changed.join(', ')}.`
          : `Обновлены данные студента ${person}.`,
      }
    }
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      if (toast.value?.id === change.eventId) toast.value = null
    }, 4000)

    app.runWithContext(() => {
      for (const key of Object.keys(times.value)) {
        if (key.endsWith(`:detail:${isu}`)) {
          const detail = useNuxtData<StudentDto | null>(key)
          detail.data.value = change.action === 'deleted' ? null : student
          app.payload.data[key] = detail.data.value
          continue
        }

        const marker = ':list:'
        const markerIndex = key.indexOf(marker)
        if (markerIndex < 0) continue

        let filters: StudentSearchRequest
        try {
          filters = studentFilters(JSON.parse(key.slice(markerIndex + marker.length)))
        } catch {
          continue
        }

        const list = useNuxtData<PageResponse<StudentDto>>(key)
        const current = list.data.value
        if (!current) continue

        const previous = change.previous
        const oldMatches = previous
          ? matchesStudent(previous, filters)
          : current.data.some((item) => item.ISU === isu)
        const newMatches =
          change.action !== 'deleted' && matchesStudent(student, filters)
        const delta = Number(newMatches) - Number(oldMatches)
        const rows = current.data.filter((item) => item.ISU !== isu)
        const existingIndex = current.data.findIndex((item) => item.ISU === isu)

        if (newMatches) {
          const ordered = sortStudents([...rows, student], filters.sort)
          const page = filters.page ?? 0
          const size = filters.size ?? current.size
          const candidateIndex = ordered.findIndex((item) => item.ISU === isu)
          const canEnterPage = page === 0
            ? candidateIndex < size
            : current.data.length > 0
              && compareStudents(student, current.data[0]!, filters.sort) >= 0
              && compareStudents(student, current.data[current.data.length - 1]!, filters.sort) <= 0

          if (existingIndex >= 0 || canEnterPage) {
            rows.splice(Math.min(candidateIndex, size - 1), 0, student)
          }
        }

        const totalElements = Math.max(0, current.totalElements + delta)
        list.data.value = {
          ...current,
          data: rows.slice(0, current.size),
          totalElements,
          totalPages: Math.ceil(totalElements / current.size),
        }
        app.payload.data[key] = list.data.value
      }
    })
  }

  async function remove(isu: number) {
    const response = await api<{ event: StudentChangedEvent }>(
      `/admin/students/${isu}`,
      { method: 'DELETE' },
    )
    applyStudentChange(response.event)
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
      Date.now() - (times.value[key] ?? 0) < 30_000
    ) {
      return app.payload.data[key] as T | undefined
    }

    return undefined
  }

  return {
    api,
    times,
    listKey,
    detailKey,
    applyStudentChange,
    toast,
    remove,
    cached,
  }
}

function matchesStudent(
  student: StudentDto,
  filters: StudentSearchRequest,
): boolean {
  return Object.entries(filters).every(([field, expected]) => {
    if (['sort', 'page', 'size'].includes(field) || expected === undefined) {
      return true
    }

    return student[field as keyof StudentDto] === expected
  })
}

function sortStudents(
  students: StudentDto[],
  sort: StudentSort | undefined,
): StudentDto[] {
  return [...students].sort((left, right) => compareStudents(left, right, sort))
}

function compareStudents(
  left: StudentDto,
  right: StudentDto,
  sort: StudentSort | undefined,
): number {
  const [sortField = 'ISU', direction = 'asc'] = String(sort ?? 'ISU,asc').split(',')
  const fields: Record<string, keyof StudentDto> = {
    checkinDate: 'checkin_date',
    isForeign: 'is_foreign',
  }
  const field = fields[sortField] ?? sortField as keyof StudentDto
  const leftValue = left[field]
  const rightValue = right[field]
  let comparison = typeof leftValue === 'number' && typeof rightValue === 'number'
    ? leftValue - rightValue
    : String(leftValue ?? '').localeCompare(String(rightValue ?? ''), 'ru')

  if (direction === 'desc') comparison *= -1
  if (comparison === 0 && field !== 'ISU') comparison = left.ISU - right.ISU
  return comparison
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
      service.times.value[currentKey] ??= 0
      const result = await service.api<PageResponse<StudentDto>>(
        '/user/students/search',
        {
          method: 'POST',
          body: studentFilters(toValue(filters)),
          signal,
        },
      )

      signal.throwIfAborted()
      service.times.value[currentKey] = Date.now()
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
      service.times.value[currentKey] ??= 0
      const result = await service.api<DataResponse<StudentDto>>(
        `/user/students/${toValue(isu)}`,
        { signal },
      )

      signal.throwIfAborted()
      service.times.value[currentKey] = Date.now()
      return result.data
    },
    {
      deep: false,
      getCachedData: (key, app, context) =>
        service.cached<StudentDto>(key, app, context.cause),
    },
  )
}
