import type {
  CurrentUser,
  LoginRequest,
  RegisterRequest,
} from '~~/shared/types/api'
import { errorStatus } from '~~/shared/utils/api-error'

export function useAuth() {
  const user = useState<CurrentUser | null>('auth:user', () => null)
  const initialized = useState('auth:initialized', () => false)
  const pending = useState('auth:pending', () => false)
  const api = useApi()
  const app = useNuxtApp()
  const studentCacheFetchedAt = useState<Record<string, number>>(
    'students:cache-fetched-at',
    () => ({}),
  )

  function clearData() {
    app.runWithContext(() =>
      clearNuxtData((key) => key.startsWith('students:')),
    )
    studentCacheFetchedAt.value = {}
  }

  async function restoreSession(
    force = false,
  ): Promise<CurrentUser | null> {
    if (initialized.value && !force) {
      return user.value
    }

    if (app._smRestore) {
      return app._smRestore
    }

    const request = (async () => {
      try {
        const current = await api<CurrentUser>('/auth/me')

        if (
          !['USER', 'ADMIN'].includes(current.role) ||
          typeof current.username !== 'string'
        ) {
          throw new Error('Некорректный профиль Java')
        }

        user.value = current
        initialized.value = true
        return current
      } catch (cause) {
        if (errorStatus(cause) !== 401) {
          throw cause
        }

        user.value = null
        initialized.value = true
        clearData()
        return null
      }
    })()

    app._smRestore = request

    try {
      return await request
    } finally {
      delete app._smRestore
    }
  }

  async function authenticate(
    path: string,
    input: LoginRequest | RegisterRequest,
  ) {
    pending.value = true

    try {
      await api(path, {
        method: 'POST',
        body: input,
      })

      clearData()

      const current = await restoreSession(true)

      if (!current) {
        throw new Error('Не удалось восстановить пользователя после входа')
      }

      return current
    } finally {
      pending.value = false
    }
  }

  async function login(input: LoginRequest): Promise<CurrentUser> {
    return authenticate('/auth/login', input)
  }

  async function register(input: RegisterRequest): Promise<CurrentUser> {
    return authenticate('/auth/register', input)
  }

  async function logout(): Promise<void> {
    pending.value = true

    try {
      await api('/auth/logout', { method: 'POST' })
    } finally {
      user.value = null
      initialized.value = true
      clearData()
      pending.value = false
    }
  }

  return {
    user,
    initialized,
    pending,
    restoreSession,
    login,
    register,
    logout,
  }
}
