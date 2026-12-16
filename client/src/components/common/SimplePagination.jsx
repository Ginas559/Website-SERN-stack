function SimplePagination({ className, page, totalPages, onPageChange, loading = false }) {
  return (
    <div className={className}>
      <button type="button" disabled={loading || page <= 1} onClick={() => onPageChange((value) => value - 1)}>Trang trước</button>
      <span>Trang {page} / {totalPages}</span>
      <button type="button" disabled={loading || page >= totalPages} onClick={() => onPageChange((value) => value + 1)}>Trang sau</button>
    </div>
  )
}

export default SimplePagination
