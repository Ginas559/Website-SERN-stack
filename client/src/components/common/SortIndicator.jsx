function SortIndicator({ active, direction }) {
  if (active) {
    return (
      <span className="admin-sort-indicator active">
        {String(direction).toUpperCase() === 'ASC' ? '▲' : '▼'}
      </span>
    )
  }
  return <span className="admin-sort-indicator">↕</span>
}

export default SortIndicator
