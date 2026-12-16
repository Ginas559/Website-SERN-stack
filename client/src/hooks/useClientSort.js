import { useMemo, useState } from 'react'

const NO_FIELDS = Object.freeze([])

function compareRows(a, b, sortBy, sortOrder, fields) {
  const { textFields, dateFields, nullableNumberFields, booleanFields } = fields
  const valA = a[sortBy]
  const valB = b[sortBy]
  const ascending = sortOrder === 'asc'

  if (textFields.includes(sortBy)) {
    return ascending
      ? String(valA || '').localeCompare(String(valB || ''), 'vi')
      : String(valB || '').localeCompare(String(valA || ''), 'vi')
  }
  if (dateFields.includes(sortBy)) {
    const timeA = valA ? new Date(valA).getTime() : 0
    const timeB = valB ? new Date(valB).getTime() : 0
    return ascending ? timeA - timeB : timeB - timeA
  }
  if (nullableNumberFields.includes(sortBy)) {
    const numA = valA !== null && valA !== undefined ? Number(valA) : -1
    const numB = valB !== null && valB !== undefined ? Number(valB) : -1
    return ascending ? numA - numB : numB - numA
  }
  if (booleanFields.includes(sortBy)) {
    const numA = valA ? 1 : 0
    const numB = valB ? 1 : 0
    return ascending ? numA - numB : numB - numA
  }
  const numA = Number(valA) || 0
  const numB = Number(valB) || 0
  return ascending ? numA - numB : numB - numA
}

export function useClientSort({
  items,
  defaultField,
  defaultOrder,
  ascendingFields = NO_FIELDS,
  textFields = NO_FIELDS,
  dateFields = NO_FIELDS,
  nullableNumberFields = NO_FIELDS,
  booleanFields = NO_FIELDS,
}) {
  const [sortBy, setSortBy] = useState(defaultField)
  const [sortOrder, setSortOrder] = useState(defaultOrder)

  const handleSort = (field) => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(field)
      setSortOrder(ascendingFields.includes(field) ? 'asc' : 'desc')
    }
  }

  const resetSort = () => {
    setSortBy(defaultField)
    setSortOrder(defaultOrder)
  }

  const sortedItems = useMemo(() => {
    if (!items || !Array.isArray(items)) return []
    const list = [...items]
    return list.sort((a, b) =>
      compareRows(a, b, sortBy, sortOrder, {
        textFields,
        dateFields,
        nullableNumberFields,
        booleanFields,
      })
    )
  }, [items, sortBy, sortOrder, textFields, dateFields, nullableNumberFields, booleanFields])

  return { sortBy, sortOrder, handleSort, resetSort, sortedItems }
}
