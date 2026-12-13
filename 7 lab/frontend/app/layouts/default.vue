<script setup lang="ts">
const auth = useAuth()
const { user, pending } = auth
const route = useRoute()
const logoutError = ref('')
const { toast } = useStudents()

async function logout() {
  logoutError.value = ''

  try {
    await auth.logout()
  } catch {
    logoutError.value =
      'Сессия в браузере завершена, но сервер не подтвердил отзыв токена.'
  } finally {
    await navigateTo(
      {
        path: '/login',
        query: logoutError.value ? { reason: 'logout-network' } : {},
      },
      { replace: true },
    )
  }
}

watch(user, (current, previous) => {
  if (!current && previous && route.meta.requiresAuth) {
    navigateTo({
      path: '/login',
      query: { redirect: route.fullPath },
    })
  }
})
</script>

<template>
  <header>
    <NuxtLink to="/">Управление студентами</NuxtLink>

    <nav aria-label="Основная навигация">
      <template v-if="user">
        <NuxtLink class="button-link" to="/students">Студенты</NuxtLink>
        <NuxtLink class="button-link" to="/rag">Объявления чата</NuxtLink>
        <NuxtLink v-if="user.role === 'ADMIN'" class="button-link" to="/students/new">
          Добавление
        </NuxtLink>
        <NuxtLink v-if="user.role === 'ADMIN'" class="button-link" to="/admin/realtime">
          Журнал и CSV
        </NuxtLink>
        <NuxtLink class="button-link" to="/profile">{{ user.username }} · {{ user.role }}</NuxtLink>
        <button class="logout-button" type="button" :disabled="pending" @click="logout">
          Выйти
        </button>
      </template>

      <template v-else>
        <NuxtLink to="/login">Вход</NuxtLink>
        <NuxtLink to="/register">Регистрация</NuxtLink>
      </template>
    </nav>

    <p v-if="logoutError" role="alert">{{ logoutError }}</p>
  </header>

  <main id="main">
    <slot />
  </main>
  <Transition name="student-toast">
    <p v-if="toast" class="student-toast" role="status" aria-live="polite" :key="toast.id">
      {{ toast.message }}
    </p>
  </Transition>
</template>

<style scoped>
.student-toast {
  position: fixed;
  z-index: 20;
  top: 1rem;
  right: 1rem;
  max-width: min(28rem, calc(100vw - 2rem));
  margin: 0;
  padding: 0.8rem 1rem;
  color: #fff;
  background: #254d3a;
  border-radius: 0.6rem;
  box-shadow: 0 8px 28px #17243b38;
}

.student-toast-enter-active,
.student-toast-leave-active { transition: opacity 180ms ease, transform 180ms ease; }
.student-toast-enter-from,
.student-toast-leave-to { opacity: 0; transform: translateY(-0.5rem); }
</style>
