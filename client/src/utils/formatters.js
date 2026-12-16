function pad2(n) {
  return String(n).padStart(2, '0')
}

export function formatCurrency(amount) {
  return Number(amount || 0).toLocaleString('vi-VN') + ' đ'
}

// "HH:mm dd/MM/yyyy" — parsed from the ISO string when possible so the value
// is shown exactly as stored, without timezone shifting.
export function formatDateTimeSlash(value, { empty = '—' } = {}) {
  if (!value) return empty
  try {
    const raw = String(value).trim()
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/)
    if (match) {
      const [, year, month, day, hours, minutes] = match
      return `${hours}:${minutes} ${day}/${month}/${year}`
    }
    const d = new Date(raw)
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())} ${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`
  } catch {
    return value
  }
}

// "dd/MM/yyyy"
export function formatDateSlash(value, { empty = '—' } = {}) {
  if (!value) return empty
  try {
    const raw = String(value).trim()
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (match) {
      const [, year, month, day] = match
      return `${day}/${month}/${year}`
    }
    const d = new Date(raw)
    return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`
  } catch {
    return value
  }
}

// Locale date-time string, guarded against Invalid Date.
export function formatDateTimeLocale(value, { empty = '—' } = {}) {
  if (!value) return empty
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? empty : date.toLocaleString('vi-VN')
}
