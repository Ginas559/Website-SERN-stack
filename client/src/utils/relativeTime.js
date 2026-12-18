const SECOND_MS = 1000
const MINUTE_MS = 60 * SECOND_MS
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

function toDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value)
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  return null
}

function formatDateSlash(date) {
  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${day}/${month}/${date.getFullYear()}`
}

export function formatRelativeTime(dateInput, now = Date.now()) {
  const date = toDate(dateInput)
  const baseMs = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
  if (!date) return ''

  const elapsed = baseMs - date.getTime()
  if (elapsed < MINUTE_MS) return 'Vừa xong'
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)} phút trước`
  if (elapsed < DAY_MS) return `${Math.floor(elapsed / HOUR_MS)} giờ trước`
  if (elapsed < 30 * DAY_MS) return `${Math.floor(elapsed / DAY_MS)} ngày trước`
  return formatDateSlash(date)
}

export default formatRelativeTime
