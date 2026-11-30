import { join } from 'node:path'

export const dataDirectory = process.env.DATA_DIRECTORY ?? '/app/data'
export const auditFile = join(dataDirectory, 'student-audit.jsonl')
export const javaApiBase = (
  process.env.JAVA_API_BASE ?? 'http://backend:8080/api'
).replace(/\/$/, '')
export const port = Number(process.env.PORT ?? 3001)
export const studentFields = [
  'ISU',
  'name',
  'group',
  'dormitory',
  'room',
  'checkin_date',
  'is_foreign',
  'note',
]
export const csvFields = [...studentFields, '_snapshot']
export const maximumBodySize = 10 * 1024 * 1024

