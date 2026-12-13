import { createHash } from 'node:crypto'
import { csvDecode, csvEncode, studentFromCsv } from './csv.js'
import { requestJavaApi, readBody, requireUser, sendJson } from './http.js'
import { getAllStudents } from './students.js'
import { handleRagRequest } from './rag-routes.js'

export async function handleRequest(request, response) {
  const url = new URL(request.url ?? '/', 'http://localhost')
  try {
    const mutatingMethod = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(
      request.method ?? '',
    )
    if (mutatingMethod && url.pathname.startsWith('/api/')) {
      const origin = request.headers.origin
      if (origin && new URL(origin).host !== request.headers.host) {
        throw Object.assign(new Error('Недопустимый источник запроса.'), {
          status: 403,
        })
      }
    }
    if (url.pathname === '/health') {
      return sendJson(response, 200, { status: 'ok' })
    }
    if (url.pathname.startsWith('/api/rag/')) {
      return await handleRagRequest(request, response, url)
    }
    if (url.pathname === '/api/realtime/export.csv' && request.method === 'GET') {
      const { token } = await requireUser(request, true)
      const students = await getAllStudents(token)
      response.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="students.csv"',
        'Cache-Control': 'no-store',
      })
      return response.end(`\uFEFF${csvEncode(students)}`)
    }
    if (url.pathname === '/api/realtime/import.csv' && request.method === 'POST') {
      const { token } = await requireUser(request, true)
      const rows = csvDecode(
        (await readBody(request)).toString('utf8').replace(/^\uFEFF/, ''),
      )
      const conflictMode = url.searchParams.get('conflict') ?? 'skip'
      if (!['skip', 'overwrite'].includes(conflictMode)) {
        throw Object.assign(new Error('Недопустимый режим конфликта.'), {
          status: 400,
        })
      }

      const currentStudents = await getAllStudents(token)
      const current = new Map(
        currentStudents.map((student) => [Number(student.ISU), student]),
      )
      const students = rows.map((row) => {
        const student = studentFromCsv(row)
        let snapshot = null
        if (row._snapshot) {
          try {
            snapshot = JSON.parse(Buffer.from(row._snapshot, 'base64').toString('utf8'))
          } catch {
            throw Object.assign(new Error(`Некорректный снимок CSV для ИСУ ${student.ISU}.`), { status: 400 })
          }
        }
        return { student, snapshot }
      })
      const isuValues = students.map(({ student }) => student.ISU)
      if (new Set(isuValues).size !== isuValues.length) {
        throw Object.assign(new Error('В CSV обнаружены повторяющиеся ИСУ.'), { status: 400 })
      }

      const summary = { created: 0, updated: 0, skipped: 0, conflicts: [] }
      const prepared = students.map(({ student, snapshot }) => {
        const existing = current.get(student.ISU)
        if (existing) {
          const snapshotHash = snapshot
            ? createHash('sha256')
                .update(JSON.stringify(snapshot))
                .digest('hex')
            : null
          const existingHash = createHash('sha256')
            .update(JSON.stringify(existing))
            .digest('hex')
          const sameAsExport = snapshotHash === existingHash

          if (!sameAsExport) {
            summary.conflicts.push(student.ISU)
          }
        }
        return { student, existing }
      })
      for (const { student, existing } of prepared) {
        if (existing && summary.conflicts.includes(student.ISU) && conflictMode === 'skip') {
          summary.skipped += 1
          continue
        }

        if (existing) {
          const result = await requestJavaApi(
            token,
            `/admin/students/${student.ISU}`,
            {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(student),
            },
          )
          const saved = result.data.data
          summary.updated += 1
          current.set(student.ISU, saved)
        } else {
          const result = await requestJavaApi(token, '/admin/students', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(student),
          })
          const saved = result.data.data
          summary.created += 1
          current.set(student.ISU, saved)
        }
      }
      return sendJson(response, 200, summary)
    }
    sendJson(response, 404, { message: 'Маршрут не найден.' })
  } catch (error) {
    sendJson(response, error.status ?? 400, {
      message: error.message ?? 'Ошибка запроса.',
      details: error.details,
    })
  }
}

