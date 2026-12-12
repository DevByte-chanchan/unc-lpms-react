const MAX_CSV_BYTES = 2 * 1024 * 1024

const parseCsvCells = (text, sep = ',') => {
  const rows = []
  let row = []
  let field = ''
  let quoted = false

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"'
        i += 1
      } else if (char === '"') {
        quoted = false
      } else {
        field += char
      }
      continue
    }

    if (char === '"' && field.length === 0) {
      quoted = true
    } else if (char === sep) {
      row.push(field)
      field = ''
    } else if (char === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (char !== '\r') {
      field += char
    }
  }

  if (quoted) throw new Error('CSV contains an unterminated quoted field.')
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

export const parseReferenceCsv = (input) => {
  const text = String(input ?? '')
  if (new TextEncoder().encode(text).byteLength > MAX_CSV_BYTES) {
    throw new Error('CSV file is larger than 2 MB.')
  }

  // Excel saves "CSV" with semicolons in some regions: the first line tells which one this file uses.
  const firstLine = text.replace(/^\uFEFF/, '').split('\n')[0] || ''
  const sep = !firstLine.includes(',') && firstLine.includes(';') ? ';' : ','
  const rows = parseCsvCells(text, sep).filter(row => row.some(cell => cell.trim() !== ''))
  if (rows.length === 0) return []

  const headers = rows[0].map((value, index) => {
    const header = value.replace(/^\uFEFF/, '').trim()
    if (!header) throw new Error(`CSV column ${index + 1} has no header.`)
    return header
  })
  if (new Set(headers.map(header => header.toLowerCase())).size !== headers.length) {
    throw new Error('CSV contains duplicate column headers.')
  }

  // More cells than columns: a value with a comma (two authors, "Korth, Sudarshan") was not in quotes, so every
  // value after it moved one column right. Stop here rather than import titles with shifted data.
  const long = rows.findIndex((cells, i) => i > 0 && cells.length > headers.length && cells.slice(headers.length).some(cell => cell.trim() !== ''))
  if (long > 0) {
    throw new Error(`Row ${long + 1} has more values than there are columns, so its values are in the wrong columns. A value with a comma (such as two authors) must be in quotes; Excel adds them when you save as CSV.`)
  }

  return rows.slice(1).map(cells => Object.fromEntries(
    headers.map((header, index) => [header, String(cells[index] ?? '').trim()])
  ))
}

export { MAX_CSV_BYTES }
