import { appendFile, mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { auditFile, dataDirectory, studentFields } from './config.js'
import { broadcast } from './realtime.js'

export async function writeAudit(user, action, student, details = {}) {
  const entry = {
    eventId: randomUUID(),
    occurredAt: new Date().toISOString(),
    actor: user.username,
    action,
    studentIsu: Number(student.ISU),
    student: studentFields.reduce(
      (value, field) => ({
        ...value,
        [field]: student[field] ?? null,
      }),
      {},
    ),
    details,
  }
  await mkdir(dataDirectory, { recursive: true })
  await appendFile(auditFile, `${JSON.stringify(entry)}\n`, 'utf8')
  const event = {
    type: 'student.changed',
    eventId: entry.eventId,
    occurredAt: entry.occurredAt,
    actor: entry.actor,
    action,
    previous: details.previous ?? null,
    student: entry.student,
  }
  broadcast(event)
  return { ...entry, event }
}

