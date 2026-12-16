import { useState } from 'react'
import { RefreshIcon } from './common/Icons'
import IsbnLookupModal from './IsbnLookupModal'
import RowEditActions from './common/RowEditActions'
import SortHeader from './common/SortHeader'
import StatusBadge from './common/StatusBadge'
import { useClientSort } from '../hooks/useClientSort'
import { formatCurrency } from '../utils/formatters'

const SORT_ASCENDING_FIELDS = ['title', 'isDelete']
const SORT_TEXT_FIELDS = ['title']
const SORT_BOOLEAN_FIELDS = ['isDelete']

function AdminBookTable({
  books = [],
  total = 0,
  page = 1,
  totalPages = 1,
  loading = false,
  search = '',
  statusFilter = 'all',
  onSearchChange,
  onStatusFilterChange,
  onResetFilters,
  onPageChange,
  onOpenCreate,
  onOpenEdit,
  onToggleStatus,
}) {
  const [isbnLookupOpen, setIsbnLookupOpen] = useState(false)
  const { sortBy, sortOrder, handleSort, resetSort, sortedItems: sortedBooks } = useClientSort({
    items: books,
    defaultField: 'id',
    defaultOrder: 'desc',
    ascendingFields: SORT_ASCENDING_FIELDS,
    textFields: SORT_TEXT_FIELDS,
    booleanFields: SORT_BOOLEAN_FIELDS,
  })
  const sortHeaderProps = { sortBy, sortOrder, onSort: handleSort }

  const handleResetFilters = () => {
    resetSort()
    if (onResetFilters) {
      onResetFilters()
    } else {
      if (onSearchChange) onSearchChange('')
      if (onStatusFilterChange) onStatusFilterChange('all')
      if (onPageChange) onPageChange(1)
    }
  }

  return (
    <div className="admin-table-container">
      <div className="admin-toolbar">
        <div className="admin-toolbar-filters">
          <input
            type="text"
            className="admin-search-input"
            placeholder="Tìm theo tiêu đề, tác giả hoặc ISBN..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          <select
            className="admin-select"
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="0">Đang bán (Hiển thị)</option>
            <option value="1">Đã ẩn (Tạm dừng)</option>
          </select>
          <button
            type="button"
            className="admin-btn-reset-filters"
            onClick={handleResetFilters}
            title="Đặt lại toàn bộ tìm kiếm, bộ lọc và sắp xếp về ban đầu"
          >
            <RefreshIcon size={14} />
            <span>Xóa bộ lọc</span>
          </button>
        </div>
        <div className="admin-action-buttons">
          <button type="button" className="admin-btn-primary" onClick={onOpenCreate}>
            + Thêm ấn phẩm mới
          </button>
          <button type="button" className="admin-btn-secondary" onClick={() => setIsbnLookupOpen(true)}>
            Quét ISBN
          </button>
        </div>
      </div>

      <div className="admin-table-wrapper">
        {loading && sortedBooks.length > 0 && <div className="admin-table-loading-bar" />}
        <table className="admin-table">
          <thead>
            <tr>
              <SortHeader
                {...sortHeaderProps}
                field="id"
                label="ID"
                style={{ width: '75px' }}
                title="Nhấn để sắp xếp theo ID"
              />
              <SortHeader
                {...sortHeaderProps}
                field="title"
                label="Ấn phẩm sách"
                style={{ minWidth: '240px' }}
                title="Nhấn để sắp xếp theo Tên sách (A-Z)"
              />
              <th style={{ width: '160px' }}>Thể loại</th>
              <SortHeader
                {...sortHeaderProps}
                field="price"
                label="Giá bán"
                style={{ width: '125px' }}
                title="Nhấn để sắp xếp theo Giá bán"
              />
              <SortHeader
                {...sortHeaderProps}
                field="discount"
                label="Giảm giá"
                style={{ width: '115px' }}
                title="Nhấn để sắp xếp theo Mức giảm giá"
              />
              <SortHeader
                {...sortHeaderProps}
                field="quantity"
                label="Tổng tồn"
                style={{ width: '105px' }}
                title="Nhấn để sắp xếp theo Tổng tồn kho đang hoạt động"
              />
              <SortHeader
                {...sortHeaderProps}
                field="isDelete"
                label="Trạng thái"
                style={{ width: '130px' }}
                title="Nhấn để sắp xếp theo Trạng thái"
              />
              <th style={{ width: '160px', textAlign: 'center' }}>Thao tác</th>
            </tr>
          </thead>
          <tbody className={loading && sortedBooks.length > 0 ? 'admin-tbody-loading' : ''}>
            {loading && sortedBooks.length === 0 ? (
              <tr>
                <td colSpan="8" className="admin-table-empty">
                  Đang tải danh sách ấn phẩm...
                </td>
              </tr>
            ) : sortedBooks.length === 0 ? (
              <tr>
                <td colSpan="8" className="admin-table-empty">
                  Không tìm thấy ấn phẩm nào phù hợp.
                </td>
              </tr>
            ) : (
              sortedBooks.map((book) => {
                const isHidden = Boolean(book.isDelete)
                return (
                  <tr
                    key={book.id}
                    className={`admin-book-row ${isHidden ? 'admin-row-muted' : ''}`}
                    onClick={() => onOpenEdit(book)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        onOpenEdit(book)
                      }
                    }}
                    tabIndex="0"
                    role="button"
                    aria-label={`Xem chi tiết ${book.title}`}
                  >
                    <td className="admin-col-id">#{book.id}</td>
                    <td>
                      <div className="admin-book-item">
                        {book.image ? (
                          <img src={book.image} alt={book.title} className="admin-book-thumb" />
                        ) : (
                          <div className="admin-book-thumb-placeholder">📖</div>
                        )}
                        <div>
                          <div className="admin-book-title">{book.title}</div>
                          <div className="admin-book-author">{book.author}</div>
                          <div className="admin-book-isbn">ISBN: {book.isbn || 'Chưa cập nhật'}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="admin-tag-list">
                        {book.categories && book.categories.length > 0 ? (
                          book.categories.map((c) => (
                            <span key={c.id} className="admin-mini-tag">{c.name}</span>
                          ))
                        ) : (
                          <span className="admin-text-muted">Chưa gán</span>
                        )}
                      </div>
                    </td>
                    <td className="admin-font-medium">{formatCurrency(book.price)}</td>
                    <td>
                      {book.discount > 0 ? (
                        <span className="admin-discount-pill">-{book.discount}%</span>
                      ) : (
                        <span className="admin-text-muted">0%</span>
                      )}
                    </td>
                    <td>{book.quantity || 0}</td>
                    <td>
                      <StatusBadge
                        variant={isHidden ? 'danger' : 'success'}
                        label={isHidden ? 'Đã ẩn' : 'Đang bán'}
                      />
                    </td>
                    <td>
                      <RowEditActions
                        hidden={isHidden}
                        stopPropagation
                        onEdit={() => onOpenEdit(book)}
                        onToggle={() => onToggleStatus(book)}
                      />
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="admin-table-footer">
        <div className="admin-total-indicator">
          Tổng cộng: <strong>{total}</strong> ấn phẩm
        </div>
        {totalPages > 1 && (
          <div className="admin-pagination">
            <button
              type="button"
              className="admin-page-btn"
              disabled={page <= 1 || loading}
              onClick={() => onPageChange(page - 1)}
            >
              ‹ Trước
            </button>
            <span className="admin-page-indicator">
              Trang {page} / {totalPages}
            </span>
            <button
              type="button"
              className="admin-page-btn"
              disabled={page >= totalPages || loading}
              onClick={() => onPageChange(page + 1)}
            >
              Sau ›
            </button>
          </div>
        )}
      </div>
      <IsbnLookupModal
        isOpen={isbnLookupOpen}
        onClose={() => setIsbnLookupOpen(false)}
        onSelectBook={onOpenEdit}
        adminMode
      />
    </div>
  )
}

export default AdminBookTable