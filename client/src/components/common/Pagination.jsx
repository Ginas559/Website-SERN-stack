function Pagination({ count, total, unitLabel, page, totalPages, onPageChange, loading = false }) {
  if (totalPages <= 1) return null

  return (
    <div className="admin-pagination">
      <div className="admin-pagination-info">
        Hiển thị <strong>{count}</strong> / <strong>{total}</strong> {unitLabel}
      </div>
      <div className="admin-pagination-controls">
        <button
          type="button"
          className="admin-page-btn"
          disabled={loading || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          &laquo; Trang trước
        </button>
        <span className="admin-page-current">
          Trang {page} / {totalPages}
        </span>
        <button
          type="button"
          className="admin-page-btn"
          disabled={loading || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Trang sau &raquo;
        </button>
      </div>
    </div>
  )
}

export default Pagination
