import { memo, useState } from 'react'
import { RefreshIcon, TagIcon, MaterialCommunityIcon } from './common/Icons'
import AdminConfirmModal from './AdminConfirmModal'
import Pagination from './common/Pagination'
import SortHeader from './common/SortHeader'
import StatusBadge from './common/StatusBadge'
import { useClientSort } from '../hooks/useClientSort'
import { useDebouncedSearch } from '../hooks/useDebouncedSearch'
import { formatCurrency, formatDateSlash } from '../utils/formatters'

const formatDate = (value) => formatDateSlash(value, { empty: 'Không giới hạn' })

const SORT_ASCENDING_FIELDS = ['code']
const SORT_TEXT_FIELDS = ['code', 'description']
const SORT_DATE_FIELDS = ['expiredAt']
const SORT_BOOLEAN_FIELDS = ['isDelete']

function getPromotionStatus(promo) {
  if (promo.isDelete) {
    return { label: 'Đã ẩn', color: '#b91c1c', bg: '#fef2f2' }
  }
  const now = new Date()
  if (promo.expiredAt && new Date(promo.expiredAt) < now) {
    return { label: 'Đã hết hạn', color: '#475569', bg: '#f1f5f9' }
  }
  if (promo.usedCount >= promo.quantity) {
    return { label: 'Hết lượt dùng', color: '#c2410c', bg: '#fff7ed' }
  }
  return { label: 'Đang áp dụng', color: '#047857', bg: '#ecfdf5' }
}

function AdminPromotionTable({
  promotions = [],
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
  const [pendingStatusPromotion, setPendingStatusPromotion] = useState(null)
  const { localSearch, handleInputChange, resetSearch } = useDebouncedSearch(search, onSearchChange)
  const { sortBy, sortOrder, handleSort, resetSort, sortedItems: sortedPromotions } = useClientSort({
    items: promotions,
    defaultField: 'id',
    defaultOrder: 'desc',
    ascendingFields: SORT_ASCENDING_FIELDS,
    textFields: SORT_TEXT_FIELDS,
    dateFields: SORT_DATE_FIELDS,
    booleanFields: SORT_BOOLEAN_FIELDS,
  })
  const sortHeaderProps = { sortBy, sortOrder, onSort: handleSort }

  const handleResetFilters = () => {
    resetSearch()
    resetSort()
    if (onResetFilters) {
      onResetFilters()
    } else {
      if (search !== '' && onSearchChange) onSearchChange('')
      if (statusFilter !== 'all' && onStatusFilterChange) onStatusFilterChange('all')
      if (page !== 1 && onPageChange) onPageChange(1)
    }
  }

  return (
    <div className="admin-table-container">
      <div className="admin-toolbar">
        <div className="admin-toolbar-filters">
          <input
            type="text"
            className="admin-search-input"
            placeholder="Tìm theo mã hoặc mô tả khuyến mãi..."
            value={localSearch}
            onChange={handleInputChange}
          />
          <select
            className="admin-filter-select"
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="active">Đang áp dụng</option>
            <option value="expired">Đã hết hạn</option>
            <option value="exhausted">Hết lượt dùng</option>
            <option value="deleted">Đã ẩn</option>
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
        <button type="button" className="admin-btn-primary" onClick={onOpenCreate}>
          + Thêm mã khuyến mãi
        </button>
      </div>

      <div className="admin-table-wrapper">
        {loading && sortedPromotions.length > 0 && <div className="admin-table-loading-bar" />}
        <table className="admin-table admin-table-promo">
          <thead>
            <tr>
              <SortHeader
                {...sortHeaderProps}
                field="code"
                label="Mã Voucher"
                title="Nhấn để sắp xếp theo Mã Voucher"
              />
              <SortHeader
                {...sortHeaderProps}
                field="value"
                label="Mức giảm"
                title="Nhấn để sắp xếp theo Mức giảm"
              />
              <SortHeader
                {...sortHeaderProps}
                field="minimumOrderValue"
                label="Điều kiện"
                title="Nhấn để sắp xếp theo Điều kiện đơn hàng"
              />
              <SortHeader
                {...sortHeaderProps}
                field="usedCount"
                label="Lượt dùng"
                style={{ textAlign: 'center' }}
                title="Nhấn để sắp xếp theo Lượt dùng"
              />
              <SortHeader
                {...sortHeaderProps}
                field="expiredAt"
                label="Thời hạn"
                title="Nhấn để sắp xếp theo Thời hạn"
              />
              <SortHeader
                {...sortHeaderProps}
                field="isDelete"
                label="Trạng thái"
                style={{ textAlign: 'center' }}
                title="Nhấn để sắp xếp theo Trạng thái"
              />
              <th className="admin-col-sticky-actions" style={{ textAlign: 'center' }}>Thao tác</th>
            </tr>
          </thead>
          <tbody className={loading && sortedPromotions.length > 0 ? 'admin-tbody-loading' : ''}>
            {loading && sortedPromotions.length === 0 ? (
              <tr>
                <td colSpan="7" className="admin-table-empty">
                  Đang tải danh sách khuyến mãi...
                </td>
              </tr>
            ) : sortedPromotions.length === 0 ? (
              <tr>
                <td colSpan="7" className="admin-table-empty">
                  Không tìm thấy mã khuyến mãi nào phù hợp.
                </td>
              </tr>
            ) : (
              sortedPromotions.map((promo) => {
                const status = getPromotionStatus(promo)
                const isHidden = Boolean(promo.isDelete)
                const isPercent = (promo.discount_type || promo.discountType) === 'PERCENT'
                const discountDisplay = isPercent ? `${promo.value}%` : formatCurrency(promo.value)
                const minOrder = promo.minimumOrderValue ?? promo.minimum_order_value ?? 0
                const maxDiscount = promo.maxDiscountValue ?? promo.max_discount_value ?? null
                const usedCount = Number(promo.usedCount ?? promo.used_count ?? 0)
                const totalQty = Math.max(1, Number(promo.quantity ?? 1))
                const startDate = promo.startDate ?? promo.start_date
                const expiredAt = promo.expiredAt ?? promo.expired_at

                return (
                  <tr key={promo.id} className={isHidden ? 'admin-row-muted' : ''}>
                    <td>
                      <div className="admin-promo-code-badge">
                        <TagIcon size={14} style={{ marginRight: '6px', color: '#0088a9' }} />
                        <strong>{promo.code}</strong>
                      </div>
                      <div className="admin-promo-meta">
                        <span className="admin-col-id">#{promo.id}</span>
                        <span>{promo.promotion_scope === 'SHIPPING' ? 'Hỗ trợ phí ship' : 'Giảm tiền hàng'}</span>
                        {promo.description && (
                          <span className="admin-promo-desc-inline" title={promo.description}>
                            • {promo.description}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span className="admin-promo-value-tag">
                        {discountDisplay}
                      </span>
                      <div className="admin-text-sub">
                        {isPercent ? 'Giảm theo %' : 'Giảm cố định'}
                      </div>
                    </td>
                    <td>
                      <div className="admin-promo-condition">
                        Đơn từ: <strong>{formatCurrency(minOrder)}</strong>
                      </div>
                      {isPercent && maxDiscount && (
                        <div className="admin-promo-condition">
                          Tối đa: <strong>{formatCurrency(maxDiscount)}</strong>
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div className="admin-promo-usage">
                        <span className="admin-promo-used-count">{usedCount}</span> / {totalQty}
                      </div>
                      <div className="admin-progress-bar-bg">
                        <div
                          className="admin-progress-bar-fill"
                          style={{
                            width: `${Math.min(100, Math.round((usedCount / totalQty) * 100))}%`,
                          }}
                        />
                      </div>
                    </td>
                    <td>
                      <div className="admin-promo-date">
                        Từ: {formatDate(startDate)}
                      </div>
                      <div className="admin-promo-date">
                        Đến: {formatDate(expiredAt)}
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <StatusBadge
                        className="admin-status-badge"
                        style={{ color: status.color, backgroundColor: status.bg }}
                        label={status.label}
                      />
                    </td>
                    <td className="admin-col-sticky-actions" style={{ textAlign: 'center' }}>
                      <div className="admin-table-actions">
                        <button
                          type="button"
                          className="admin-btn-action edit"
                          onClick={() => onOpenEdit(promo)}
                          title="Chỉnh sửa khuyến mãi"
                        >
                          <MaterialCommunityIcon name="pencil" size={15} />Sửa
                        </button>
                        <button
                          type="button"
                          className={`admin-btn-action ${isHidden ? 'restore' : 'delete'}`}
                           onClick={() => setPendingStatusPromotion(promo)}
                          title={isHidden ? 'Khôi phục khuyến mãi' : 'Ẩn khuyến mãi'}
                        >
                          <><MaterialCommunityIcon name={isHidden ? 'eye-outline' : 'eye-off-outline'} size={15} />{isHidden ? 'Mở' : 'Ẩn'}</>
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <Pagination
        count={promotions.length}
        total={total}
        unitLabel="khuyến mãi"
        page={page}
        totalPages={totalPages}
        onPageChange={onPageChange}
        loading={loading}
      />

      <AdminConfirmModal
        isOpen={Boolean(pendingStatusPromotion)}
        title={pendingStatusPromotion?.isDelete ? 'Xác nhận khôi phục khuyến mãi' : 'Xác nhận ẩn khuyến mãi'}
        message={pendingStatusPromotion?.isDelete ? `Bạn có muốn khôi phục mã “${pendingStatusPromotion?.code || 'khuyến mãi này'}” không?` : `Bạn có muốn ẩn mã “${pendingStatusPromotion?.code || 'khuyến mãi này'}” không?`}
        confirmLabel={pendingStatusPromotion?.isDelete ? 'Xác nhận khôi phục' : 'Xác nhận ẩn'}
        danger={!pendingStatusPromotion?.isDelete}
        onCancel={() => setPendingStatusPromotion(null)}
        onConfirm={() => {
          const promotion = pendingStatusPromotion
          setPendingStatusPromotion(null)
          onToggleStatus(promotion)
        }}
      />
    </div>
  )
}

export default memo(AdminPromotionTable)
