import { useState, useMemo } from 'react'
import { RefreshIcon, TagIcon } from './common/Icons'
import AdminConfirmModal from './AdminConfirmModal'
import RowEditActions from './common/RowEditActions'
import SortHeader from './common/SortHeader'
import StatusBadge from './common/StatusBadge'
import { useClientSort } from '../hooks/useClientSort'

const SORT_ASCENDING_FIELDS = ['id', 'name', 'isDelete']
const SORT_TEXT_FIELDS = ['name']
const SORT_BOOLEAN_FIELDS = ['isDelete']

function AdminCategoryTable({
  categories = [],
  loading = false,
  search = '',
  onSearchChange,
  onResetFilters,
  onOpenCreate,
  onOpenEdit,
  onToggleStatus,
}) {
  const [pendingStatusCategory, setPendingStatusCategory] = useState(null)

  const filteredCategories = useMemo(() => {
    return categories.filter((cat) => {
      if (!search || !search.trim()) return true
      const term = search.trim().toLowerCase()
      return (
        (cat.name && cat.name.toLowerCase().includes(term)) ||
        (cat.description && cat.description.toLowerCase().includes(term))
      )
    })
  }, [categories, search])

  const { sortBy, sortOrder, handleSort, resetSort, sortedItems: visibleCategories } = useClientSort({
    items: filteredCategories,
    defaultField: 'id',
    defaultOrder: 'asc',
    ascendingFields: SORT_ASCENDING_FIELDS,
    textFields: SORT_TEXT_FIELDS,
    booleanFields: SORT_BOOLEAN_FIELDS,
  })
  const sortHeaderProps = { sortBy, sortOrder, onSort: handleSort }

  const handleResetFilters = () => {
    resetSort()
    if (onResetFilters) {
      onResetFilters()
    } else if (onSearchChange) {
      onSearchChange('')
    }
  }

  return (
    <div className="admin-table-container">
      <div className="admin-toolbar">
        <div className="admin-toolbar-filters">
          <input
            type="text"
            className="admin-search-input"
            placeholder="Tìm theo tên thể loại, mô tả..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          <button
            type="button"
            className="admin-btn-reset-filters"
            onClick={handleResetFilters}
            title="Đặt lại tìm kiếm và sắp xếp về ban đầu"
          >
            <RefreshIcon size={14} />
            <span>Xóa bộ lọc</span>
          </button>
        </div>
        <button type="button" className="admin-btn-primary" onClick={onOpenCreate}>
          + Thêm thể loại mới
        </button>
      </div>

      <div className="admin-table-wrapper">
        {loading && visibleCategories.length > 0 && <div className="admin-table-loading-bar" />}
        <table className="admin-table admin-category-table">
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
                field="name"
                label="Tên thể loại"
                style={{ width: '230px' }}
                title="Nhấn để sắp xếp theo Tên thể loại (A-Z)"
              />
              <th style={{ minWidth: '240px' }}>Mô tả</th>
              <SortHeader
                {...sortHeaderProps}
                field="bookCount"
                label="Số sách liên kết"
                style={{ width: '165px', textAlign: 'center' }}
                title="Nhấn để sắp xếp theo Số sách liên kết"
              />
              <SortHeader
                {...sortHeaderProps}
                field="isDelete"
                label="Trạng thái"
                style={{ width: '135px' }}
                title="Nhấn để sắp xếp theo Trạng thái"
              />
              <th style={{ width: '160px', textAlign: 'center' }}>Thao tác</th>
            </tr>
          </thead>
          <tbody className={loading && visibleCategories.length > 0 ? 'admin-tbody-loading' : ''}>
            {loading && visibleCategories.length === 0 ? (
              <tr>
                <td colSpan="6" className="admin-table-empty">
                  Đang tải danh sách thể loại...
                </td>
              </tr>
            ) : visibleCategories.length === 0 ? (
              <tr>
                <td colSpan="6" className="admin-table-empty">
                  Không tìm thấy thể loại nào.
                </td>
              </tr>
            ) : (
              visibleCategories.map((cat) => {
                const isHidden = Boolean(cat.isDelete)
                return (
                  <tr key={cat.id} className={isHidden ? 'admin-row-muted' : ''}>
                    <td className="admin-col-id">#{cat.id}</td>
                    <td>
                      <div className="admin-category-item">
                        <div className="admin-category-icon"><TagIcon size={20} /></div>
                        <div className="admin-category-name">{cat.name}</div>
                      </div>
                    </td>
                    <td>
                      <div className="admin-category-desc">
                        {cat.description || <span className="admin-text-muted">Chưa có mô tả</span>}
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span className="admin-book-count-badge">
                        {cat.bookCount ?? cat.book_count ?? 0} sách
                      </span>
                    </td>
                    <td>
                      <StatusBadge
                        variant={isHidden ? 'danger' : 'success'}
                        label={isHidden ? 'Đã ẩn' : 'Hoạt động'}
                      />
                    </td>
                    <td>
                      <RowEditActions
                        hidden={isHidden}
                        onEdit={() => onOpenEdit(cat)}
                        onToggle={() => setPendingStatusCategory(cat)}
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
          Tổng cộng: <strong>{visibleCategories.length}</strong> thể loại
        </div>
      </div>

      <AdminConfirmModal
        isOpen={Boolean(pendingStatusCategory)}
        title={pendingStatusCategory?.isDelete ? 'Xác nhận khôi phục thể loại' : 'Xác nhận ẩn thể loại'}
        message={pendingStatusCategory?.isDelete ? `Bạn có muốn khôi phục “${pendingStatusCategory?.name || 'thể loại này'}” không?` : `Bạn có muốn ẩn “${pendingStatusCategory?.name || 'thể loại này'}” không?`}
        confirmLabel={pendingStatusCategory?.isDelete ? 'Xác nhận khôi phục' : 'Xác nhận ẩn'}
        danger={!pendingStatusCategory?.isDelete}
        onCancel={() => setPendingStatusCategory(null)}
        onConfirm={() => {
          const category = pendingStatusCategory
          setPendingStatusCategory(null)
          onToggleStatus(category)
        }}
      />
    </div>
  )
}

export default AdminCategoryTable
