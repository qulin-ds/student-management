import { csvFields, studentFields } from './config.js'

function csvCell(value) {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function csvEncode(rows) {
  const encodedRows = rows.map((row) => {
    const cells = csvFields.map((field) => {
      const value = field === '_snapshot'
        ? Buffer.from(JSON.stringify(row)).toString('base64')
        : row[field]

      return csvCell(value)
    })

    return cells.join(',')
  })

  return [csvFields.join(','), ...encodedRows].join('\r\n') + '\r\n'
}

export function csvDecode(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  let afterQuote = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (char === '"') {
        quoted = false
        afterQuote = true
      } else {
        cell += char
      }
    } else if (afterQuote) {
      if (char === ',' || char === '\n') {
        if (char === ',') {
          row.push(cell)
          cell = ''
        } else {
          row.push(cell.replace(/\r$/, ''))
          rows.push(row)
          row = []
          cell = ''
        }
        afterQuote = false
      } else if (char === '\r' && text[index + 1] === '\n') {
        continue
      } else {
        throw new Error('CSV содержит символ после закрывающей кавычки.')
      }
    } else if (char === '"' && cell.length === 0) {
      quoted = true
    } else if (char === '"') {
      throw new Error('CSV содержит кавычку внутри неэкранированного поля.')
    } else if (char === ',') {
      row.push(cell)
      cell = ''
    } else if (char === '\n') {
      row.push(cell.replace(/\r$/, ''))
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += char
    }
  }
  if (quoted) {
    throw new Error('CSV содержит незакрытую кавычку.')
  }
  if (cell.length || row.length) {
    row.push(cell.replace(/\r$/, ''))
    rows.push(row)
  }

  const header = rows.shift()?.map((value) => value.replace(/^\uFEFF/, '')) ?? []
  if (!studentFields.every((field) => header.includes(field))) {
    throw new Error('В CSV отсутствуют обязательные столбцы студентов.')
  }

  return rows
    .filter((values) => values.some((value) => value !== ''))
    .map((values) =>
      Object.fromEntries(
        header.map((field, index) => [field, values[index] ?? '']),
      ),
    )
}

export function studentFromCsv(row) {
  const student = {
    ISU: Number(row.ISU),
    name: row.name,
    group: row.group,
    dormitory: Number(row.dormitory),
    room: Number(row.room),
    checkin_date: row.checkin_date,
    is_foreign: row.is_foreign === 'true',
    note: row.note || null,
  }
  const valid =
    Number.isInteger(student.ISU)
    && Number.isInteger(student.dormitory)
    && Number.isInteger(student.room)
    && student.name
    && student.group
    && /^\d{4}-\d{2}-\d{2}$/.test(student.checkin_date)
    && ['true', 'false'].includes(row.is_foreign)

  if (!valid) {
    throw new Error(
      `Некорректная строка CSV для ИСУ ${row.ISU || 'не задан'}.`,
    )
  }

  return student
}

