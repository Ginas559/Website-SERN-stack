import SortIndicator from './SortIndicator'

function SortHeader({ field, label, sortBy, sortOrder, onSort, style, title, ...rest }) {
  const isSorted = sortBy === field
  const ariaSort = isSorted
    ? String(sortOrder).toLowerCase() === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none'

  return (
    <th
      {...rest}
      className={`admin-th-sortable ${isSorted ? 'sorted' : ''}`}
      style={style}
      aria-sort={ariaSort}
      onClick={() => onSort(field)}
      title={title}
    >
      {label} <SortIndicator active={isSorted} direction={sortOrder} />
    </th>
  )
}

export default SortHeader
