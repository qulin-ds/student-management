<script setup lang="ts">
import type { SortField, StudentDto } from '~~/shared/types/api'

withDefaults(
  defineProps<{
    students?: StudentDto[]
    isAdmin?: boolean
    pending?: boolean
  }>(),
  {
    students: () => [],
  },
)

defineEmits<{
  remove: [isu: number]
  sort: [field: SortField]
}>()
</script>

<template>
  <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th>
            <button class="sort-button" @click="$emit('sort', 'ISU')">ИСУ</button>
          </th>
          <th>
            <button class="sort-button" @click="$emit('sort', 'name')">ФИО</button>
          </th>
          <th>Группа</th>
          <th>Общежитие</th>
          <th>Комната</th>
          <th>Дата</th>
          <th>Иностранец</th>
          <th>Заметка</th>
          <th>Действия</th>
        </tr>
      </thead>

      <tbody>
        <tr v-for="student in students" :key="student.ISU">
          <td>{{ student.ISU }}</td>
          <td>{{ student.name }}</td>
          <td>{{ student.group }}</td>
          <td>{{ student.dormitory }}</td>
          <td>{{ student.room }}</td>
          <td>{{ student.checkin_date }}</td>
          <td>{{ student.is_foreign ? 'Да' : 'Нет' }}</td>
          <td>{{ student.note }}</td>
          <td>
            <div class="student-row-actions">
            <NuxtLink class="button-link" :to="`/students/${student.ISU}`">Открыть</NuxtLink>

            <template v-if="isAdmin">
              ·
              <NuxtLink class="button-link" :to="`/students/${student.ISU}/edit`">
                Изменить
              </NuxtLink>
              <button
                :disabled="pending"
                @click="$emit('remove', student.ISU)"
              >
                Удалить
              </button>
            </template>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.student-row-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
}

.student-row-actions .button-link,
.student-row-actions button {
  width: 6.5rem;
  height: 2.5rem;
  margin: 0;
}
</style>
