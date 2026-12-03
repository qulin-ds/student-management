import { javaApiBase, maximumBodySize } from './config.js'

export async function readBody(request) {
  const chunks = []
  let size = 0

  for await (const chunk of request) {
    size += chunk.length
    if (size > maximumBodySize) {
      throw Object.assign(new Error('Размер запроса превышает 10 МБ.'), {
        status: 413,
      })
    }
    chunks.push(chunk)
  }

  return Buffer.concat(chunks)
}

export function sendJson(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(value))
}

export function accessToken(request) {
  const authorization = request.headers.authorization ?? ''
  if (authorization.startsWith('Bearer ')) return authorization.slice('Bearer '.length)
  const cookie = request.headers.cookie ?? ''
  const entry = cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('sm_access='))
  return entry ? decodeURIComponent(entry.slice('sm_access='.length)) : ''
}

export async function currentUser(token) {
  if (!token) {
    throw Object.assign(new Error('Требуется вход в систему.'), {
      status: 401,
    })
  }
  let response
  try {
    response = await fetch(`${javaApiBase}/auth/me`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    throw Object.assign(new Error('Java backend недоступен.'), { status: 503 })
  }
  if (!response.ok) {
    throw Object.assign(new Error('Сессия недействительна или истекла.'), {
      status: response.status === 401 ? 401 : 502,
    })
  }
  return response.json()
}

export async function requireUser(request, adminOnly = false) {
  const user = await currentUser(accessToken(request))
  if (adminOnly && user.role !== 'ADMIN') {
    throw Object.assign(new Error('Недостаточно прав.'), { status: 403 })
  }
  return { user, token: accessToken(request) }
}

export async function requestJavaApi(token, path, options = {}) {
  let response
  try {
    response = await fetch(`${javaApiBase}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options.headers ?? {}),
      },
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw Object.assign(new Error('Java backend недоступен.'), { status: 503 })
  }
  const body = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    throw Object.assign(
      new Error(body?.error?.message ?? 'Java backend отклонил запрос.'),
      { status: response.status, details: body },
    )
  }
  return body
}

