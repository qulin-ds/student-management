<script setup lang="ts">
import { computed, ref } from 'vue'
import type {
  ApiError,
  StudentCreateRequest,
  StudentDto,
} from '~~/shared/types/api'
import type { StudentChangedEvent } from '~/composables/useStudents'

interface OperationError {
  message: string
  status: number
  details: Record<string, string>
}

definePageMeta({
  requiresAuth: true,
  roles: ['ADMIN'],
  validate: route => /^\d{6}$/.test(String(route.params.id)),
})

const route = useRoute()
const api = useApi()
const students = useStudents()
const pending = ref(false)
const error = ref<OperationError | null>(null)
const fieldErrors = ref<Record<string, string>>({})
const isu = computed(() => Number(route.params.id))

const {
  data: initialStudent,
  error: loadError,
  pending: loading,
} = await useStudentCard(isu)

if (loadError.value) {
  const source = loadError.value as {
    data?: { error?: ApiError }
    statusCode?: number
    statusMessage?: string
    message?: string
  }
  const apiError = source.data?.error

  throw createError({
    statusCode:
      apiError?.status
      ?? source.statusCode
      ?? (source as { status?: number }).status
      ?? 503,
    statusMessage:
      apiError?.message ??
      source.statusMessage ??
      source.message ??
      'Не удалось загрузить данные студента',
  })
}

if (!initialStudent.value) {
  throw createError({
    statusCode: 404,
    statusMessage: 'Студент не найден',
  })
}

function normalizeError(
  value: unknown,
  fallbackMessage = 'Не удалось загрузить данные студента.',
): OperationError {
  const source = value as {
    data?: { error?: ApiError }
    statusCode?: number
    statusMessage?: string
    message?: string
  }
  const apiError = source.data?.error

  return {
    message:
      apiError?.message ??
      source.statusMessage ??
      source.message ??
      'Не удалось сохранить изменения. Повторите попытку.',
    status: apiError?.status ?? source.statusCode ?? (source as { status?: number }).status ?? 0,
    details: apiError?.details ?? (source as { details?: Record<string, string> }).details ?? {},
  }
}

async function updateStudent(payload: StudentCreateRequest) {
  if (pending.value) {
    return
  }

  pending.value = true
  error.value = null
  fieldErrors.value = {}

  try {
    const request: StudentCreateRequest = {
      ...payload,
      ISU: isu.value,
    }

    const response = await api<
      DataResponse<StudentDto> & { event: StudentChangedEvent }
    >(`/admin/students/${isu.value}`, {
      method: 'PUT',
      body: request,
    })

    students.handleStudentUpdate(response.event)

    await navigateTo(`/students/${isu.value}`)
  } catch (cause) {
    error.value = normalizeError(
      cause,
      'Не удалось сохранить изменения. Повторите попытку.',
    )
    fieldErrors.value = error.value.details
  } finally {
    pending.value = false
  }
}

function cancelEditing() {
  return navigateTo(`/students/${isu.value}`)
}
</script>

<template>
  <section>
    <h1>Редактирование студента</h1>

    <LoadingIndicator :active="loading" />
    <ErrorMessage :error="error" />
    <p v-if="!loading && initialStudent === null" role="status">
      Студент удалён в другом окне.
    </p>

    <StudentForm
      v-if="initialStudent"
      mode="edit"
      :initial-student="initialStudent"
      :pending="pending"
      :errors="fieldErrors"
      @submit="updateStudent"
      @cancel="cancelEditing"
    />
  </section>
</template>
