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
  if (
    new Set(header).size !== header.length
    || !studentFields.every((field) => header.includes(field))
  ) {
    throw new Error('В CSV отсутствуют обязательные столбцы студентов.')
  }

  return rows
    .filter((values) => values.some((value) => value !== ''))
    .map((values, index) => {
      if (values.length !== header.length) {
        throw new Error(`В строке ${index + 2} CSV неверное число столбцов.`)
      }
      return Object.fromEntries(header.map((field, column) => [field, values[column]]))
    })
}

export function studentFromCsv(row) {
  const isuText = String(row.ISU ?? '').trim()
  const dormitoryText = String(row.dormitory ?? '').trim()
  const roomText = String(row.room ?? '').trim()
  const student = {
    ISU: Number(isuText),
    name: String(row.name ?? '').trim(),
    group: String(row.group ?? '').trim(),
    dormitory: Number(dormitoryText),
    room: Number(roomText),
    checkin_date: String(row.checkin_date ?? '').trim(),
    is_foreign: row.is_foreign === 'true',
    note: String(row.note ?? '').trim() || null,
  }
  const valid =
    /^\d{6}$/.test(isuText)
    && student.ISU >= 100000 && student.ISU <= 999999
    && /^\d+$/.test(dormitoryText)
    && student.dormitory >= 1 && student.dormitory <= 20
    && /^\d+$/.test(roomText)
    && student.room >= 1000 && student.room <= 9999
    && /^[A-Za-zА-Яа-яЁё]{2,}(?:-[A-Za-zА-Яа-яЁё]{2,})*(?: [A-Za-zА-Яа-яЁё]{2,}(?:-[A-Za-zА-Яа-яЁё]{2,})*){1,2}$/.test(student.name)
    && student.name.length <= 60
    && /^[A-Za-zА-Яа-яЁё][0-9]{4,5}$/.test(student.group)
    && isRealDate(student.checkin_date)
    && student.checkin_date >= '2016-01-01'
    && student.checkin_date <= new Date().toISOString().slice(0, 10)
    && ['true', 'false'].includes(row.is_foreign)
    && (!student.note || student.note.length <= 2000)

  if (!valid) {
    throw new Error(
      `Некорректная строка CSV для ИСУ ${row.ISU || 'не задан'}.`,
    )
  }

  return student
}

function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

