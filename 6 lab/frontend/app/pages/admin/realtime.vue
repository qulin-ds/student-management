<script setup lang="ts">
import { errorStatus } from '~~/shared/utils/api-error'

const serverError502 = 'Ошибка 502 — ошибка на стороне сервера.'

definePageMeta({
  requiresAuth: true,
  roles: ['ADMIN'],
})

interface AuditEntry {
  eventId: string
  occurredAt: string
  actor: string
  action: string
  studentIsu: number
}

const entries = ref<AuditEntry[]>([])
const selectedFile = ref<File | null>(null)
const loading = ref(false)
const message = ref('')
const conflictMode = ref<'skip' | 'overwrite'>('skip')
const api = useApi()
const { auditRevision, handleStudentUpdate } = useStudents()
watch(auditRevision, loadAudit)

function selectFile(event: Event) {
  const input = event.target
  selectedFile.value = input instanceof HTMLInputElement ? input.files?.[0] ?? null : null
}

async function loadAudit() {
  loading.value = true
  try {
    await api('/auth/me')
    const loadedEntries = await api<AuditEntry[]>('/admin/audit?limit=100')
    entries.value = loadedEntries
    message.value = ''
  } catch (cause) {
    const error = cause as { data?: { message?: string } }
    message.value = error.data?.message ?? 'Не удалось загрузить журнал.'
  } finally {
    loading.value = false
  }
}

async function importCsv() {
  if (!selectedFile.value) return
  loading.value = true
  try {
    await api('/auth/me')
    const csv = await selectedFile.value.text()
    const result = await $fetch<{
      created: number
      updated: number
      skipped: number
      event?: import('~/composables/useStudents').StudentUpdate
      conflicts: number[]
    }>(`/api/realtime/import.csv?conflict=${conflictMode.value}`, {
      method: 'POST',
      body: csv,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
      },
    })
    if (result.event) handleStudentUpdate(result.event)
    const summary = [
      `Создано: ${result.created}`,
      `обновлено: ${result.updated}`,
      `пропущено: ${result.skipped}`,
      `конфликтов: ${result.conflicts.length}.`,
    ].join('; ')
    selectedFile.value = null
    await loadAudit()
    message.value = summary
  } catch (cause) {
    const error = cause as {
      data?: {
        message?: string
        created?: number
        updated?: number
        skipped?: number
        conflicts?: number[]
      }
    }
    if (errorStatus(cause) === 502) {
      message.value = serverError502
      return
    }
    const conflicts = error.data?.conflicts
    if (conflicts?.length) {
      message.value = [
        `Создано: ${error.data?.created ?? 0}`,
        `обновлено: ${error.data?.updated ?? 0}`,
        `пропущено: ${error.data?.skipped ?? 0}.`,
        `Конфликты ИСУ: ${conflicts.join(', ')}.`,
      ].join('; ')
    } else {
      message.value = error.data?.message ?? 'Не удалось импортировать CSV.'
    }
  } finally {
    loading.value = false
  }
}

async function exportCsv() {
  try {
    await api('/auth/me')
    const file = await $fetch<Blob>('/api/realtime/export.csv', { responseType: 'blob', retry: 0 })
    const url = URL.createObjectURL(file)
    const download = document.createElement('a')
    download.href = url
    download.download = 'students.csv'
    download.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    message.value = ''
  } catch (cause) {
    message.value = errorStatus(cause) === 502 ? serverError502 : 'Не удалось скачать CSV.'
  }
}

onMounted(loadAudit)
</script>

<template>
  <section>
    <h1>Журнал и обмен CSV</h1>
    <p>Изменения студентов поступают всем вошедшим пользователям через SSE.</p>

    <section aria-labelledby="csv-title">
      <h2 id="csv-title">CSV</h2>
      <p>
        <button type="button" :disabled="loading" @click="exportCsv">
          Скачать список студентов
        </button>
      </p>
      <label for="csv-file">Файл CSV для импорта</label>
      <input id="csv-file" type="file" accept=".csv,text/csv" @change="selectFile">
      <label for="conflict-mode">Если строка изменилась после экспорта</label>
      <select id="conflict-mode" v-model="conflictMode">
        <option value="skip">Пропустить строку</option>
        <option value="overwrite">Перезаписать строку</option>
      </select>
      <button
        type="button"
        :disabled="loading || !selectedFile"
        @click="importCsv"
      >
        Импортировать
      </button>
    </section>

    <p v-if="message" role="status">{{ message }}</p>

    <section aria-labelledby="audit-title">
      <h2 id="audit-title">Последние действия</h2>
      <button type="button" :disabled="loading" @click="loadAudit">
        Обновить журнал
      </button>
      <p v-if="loading">Загрузка…</p>
      <p v-else-if="entries.length === 0">Записей пока нет.</p>
      <ol v-else>
        <li v-for="entry in entries" :key="entry.eventId">
          {{ new Date(entry.occurredAt).toLocaleString('ru-RU') }} ·
          {{ entry.actor }} · {{ entry.action }} · ИСУ {{ entry.studentIsu }}
        </li>
      </ol>
    </section>
  </section>
</template>
