import { memo, useState, useEffect, useRef } from 'react'
import { RefreshIcon, MaterialCommunityIcon } from './common/Icons'
import AdminConfirmModal from './AdminConfirmModal'
import Pagination from './common/Pagination'
import SortHeader from './common/SortHeader'
import { useClientSort } from '../hooks/useClientSort'
import { useDebouncedSearch } from '../hooks/useDebouncedSearch'
import { formatDateSlash } from '../utils/formatters'

function formatShortUserId(id) {
  const raw = String(id || '').trim()
  if (!raw) return '—'
  if (raw.length <= 14) return raw
  return `${raw.slice(0, 6)}…${raw.slice(-4)}`
}

const formatDate = formatDateSlash

const SORT_ASCENDING_FIELDS = ['full_name', 'email']
const SORT_TEXT_FIELDS = ['full_name', 'email', 'phone_number', 'role']
const SORT_DATE_FIELDS = ['createdAt']
const SORT_BOOLEAN_FIELDS = ['isVip', 'isDelete']

function AdminUserTable({
  users = [],
  total = 0,
  page = 1,
  totalPages = 1,
  loading = false,
  search = '',
  statusFilter = 'all',
  roleFilter = 'all',
  vipFilter = 'all',
  branchFilter = 'all',
  branches = [],
  onSearchChange,
  onStatusFilterChange,
  onRoleFilterChange,
  onVipFilterChange,
  onBranchFilterChange,
  onResetFilters,
  onPageChange,
  onViewDetail,
  onRequestBlock,
  onRestoreUser,
  onOpenStaffCreate,
  onManageStaff,
}) {
  const [pendingRestoreUser, setPendingRestoreUser] = useState(null)
  const [copiedUserId, setCopiedUserId] = useState(null)
  const copyTimerRef = useRef(null)
  const { localSearch, handleInputChange, resetSearch, cancelSearch } = useDebouncedSearch(search, onSearchChange)
  const { sortBy, sortOrder, handleSort, resetSort, sortedItems: sortedUsers } = useClientSort({
    items: users,
    defaultField: 'createdAt',
    defaultOrder: 'desc',
    ascendingFields: SORT_ASCENDING_FIELDS,
    textFields: SORT_TEXT_FIELDS,
    dateFields: SORT_DATE_FIELDS,
    booleanFields: SORT_BOOLEAN_FIELDS,
  })
  const sortHeaderProps = { sortBy, sortOrder, onSort: handleSort }

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current)
      }
    }
  }, [cancelSearch])

  const handleCopyUserId = async (userId) => {
    const rawId = String(userId || '').trim()
    if (!rawId) return
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(rawId)
      } else {
        const textarea = document.createElement('textarea')
        textarea.value = rawId
        textarea.setAttribute('readonly', '')
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        document.execCommand('copy')
        document.body.removeChild(textarea)
      }
      setCopiedUserId(rawId)
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedUserId(null)
      }, 1800)
    } catch {
      return
    }
  }

  const handleResetFilters = () => {
    resetSearch()
    resetSort()
    if (onResetFilters) {
      onResetFilters()
    } else {
      if (search !== '' && onSearchChange) onSearchChange('')
      if (statusFilter !== 'all' && onStatusFilterChange) onStatusFilterChange('all')
      if (roleFilter !== 'all' && onRoleFilterChange) onRoleFilterChange('all')
      if (vipFilter !== 'all' && onVipFilterChange) onVipFilterChange('all')
      if (branchFilter !== 'all' && onBranchFilterChange) onBranchFilterChange('all')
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
            placeholder="Tìm theo tên, email, SĐT..."
            value={localSearch}
            onChange={handleInputChange}
          />
          <select
            className="admin-filter-select"
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="0">Đang hoạt động</option>
            <option value="1">Đang bị khóa</option>
          </select>
          <select
            className="admin-filter-select"
            value={roleFilter}
            onChange={(e) => onRoleFilterChange(e.target.value)}
          >
            <option value="all">Tất cả vai trò</option>
            <option value="admin">Quản trị viên</option>
            <option value="customer">Khách hàng</option>
            <option value="shipper">Shipper</option>
            <option value="manager">Manager</option>
            <option value="employee">Employee</option>
          </select>
          <select
            className="admin-filter-select"
            value={branchFilter}
            onChange={(e) => onBranchFilterChange(e.target.value)}
            aria-label="Lọc theo chi nhánh"
          >
            <option value="all">Tất cả chi nhánh</option>
            {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} ({branch.code})</option>)}
          </select>
          <select
            className="admin-filter-select"
            value={vipFilter}
            onChange={(e) => onVipFilterChange(e.target.value)}
          >
            <option value="all">Tất cả hạng</option>
            <option value="1">Khách hàng VIP</option>
            <option value="0">Thường</option>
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
        <button
          type="button"
          className="admin-btn-primary"
          onClick={onOpenStaffCreate}
        >
          + Tạo tài khoản nhân viên
        </button>
      </div>

      <div className="admin-table-wrapper">
        {loading && sortedUsers.length > 0 && <div className="admin-table-loading-bar" />}
        <table className="admin-table admin-user-table">
          <thead>
            <tr>
              <SortHeader
                {...sortHeaderProps}
                field="full_name"
                label="Thành viên"
                style={{ minWidth: '220px' }}
                title="Nhấn để sắp xếp theo Tên độc giả"
              />
              <SortHeader
                {...sortHeaderProps}
                field="email"
                label="Thông tin liên hệ"
                style={{ width: '240px' }}
                title="Nhấn để sắp xếp theo Email"
              />
              <SortHeader
                {...sortHeaderProps}
                field="role"
                label="Vai trò"
                style={{ width: '130px', textAlign: 'center' }}
                title="Nhấn để sắp xếp theo Vai trò"
              />
              <SortHeader
                {...sortHeaderProps}
                field="isVip"
                label="Đặc quyền"
                style={{ width: '140px', textAlign: 'center' }}
                title="Nhấn để sắp xếp theo Đặc quyền VIP"
              />
              <SortHeader
                {...sortHeaderProps}
                field="isDelete"
                label="Trạng thái"
                style={{ width: '140px', textAlign: 'center' }}
                title="Nhấn để sắp xếp theo Trạng thái"
              />
              <SortHeader
                {...sortHeaderProps}
                field="createdAt"
                label="Ngày tạo"
                style={{ width: '130px' }}
                title="Nhấn để sắp xếp theo Ngày tạo (Mới nhất / Cũ nhất)"
              />
              <th style={{ width: '180px', textAlign: 'center' }}>Thao tác</th>
            </tr>
          </thead>
          <tbody className={loading && sortedUsers.length > 0 ? 'admin-tbody-loading' : ''}>
            {loading && sortedUsers.length === 0 ? (
              <tr>
                <td colSpan="7" className="admin-table-empty">
                  Đang tải danh sách người dùng...
                </td>
              </tr>
            ) : sortedUsers.length === 0 ? (
              <tr>
                <td colSpan="7" className="admin-table-empty">
                  Không tìm thấy người dùng nào phù hợp.
                </td>
              </tr>
            ) : (
              sortedUsers.map((user) => {
                const isBlocked = Boolean(user.isDelete)
                const hasAdminRole = user.role === 'Admin'
                const roleLabels = {
                  Admin: 'Quản trị viên',
                  Customer: 'Khách hàng',
                  Shipper: 'Shipper',
                  Manager: 'Manager',
                  Employee: 'Employee',
                }
                const rawUserId = String(user.id || '').trim()
                const isCopied = copiedUserId === rawUserId

                return (
                  <tr
                    key={user.id}
                    className={`${isBlocked ? 'admin-row-muted ' : ''}admin-user-clickable-row`}
                    onClick={() => onViewDetail(user)}
                    title="Bấm để xem chi tiết người dùng"
                  >
                    <td>
                      <div className="admin-user-cell">
                        <div className="admin-user-avatar-small">
                          {(user.full_name || user.fullName) ? (user.full_name || user.fullName).charAt(0).toUpperCase() : 'U'}
                        </div>
                        <div>
                          <div className="admin-user-name">{user.full_name || user.fullName || 'Chưa đặt tên'}</div>
                          <div className="admin-user-id-row">
                            <span className="admin-user-id-code" title={`#${rawUserId}`}>
                              #{formatShortUserId(rawUserId)}
                            </span>
                            <button
                              type="button"
                              className={`admin-copy-id-btn ${isCopied ? 'copied' : ''}`}
                              onClick={(event) => {
                                event.stopPropagation()
                                handleCopyUserId(rawUserId)
                              }}
                              title={isCopied ? 'Đã sao chép ID đầy đủ' : `Sao chép ID đầy đủ: ${rawUserId}`}
                            >
                               {isCopied ? '✓ Đã chép' : <><MaterialCommunityIcon name="clipboard-text" size={14} />Chép</>}
                            </button>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                        <div className="admin-contact-email"><MaterialCommunityIcon name="email" size={14} /> {user.email}</div>
                      <div className="admin-contact-phone">
                          <MaterialCommunityIcon name="cellphone" size={14} /> {user.phone_number || user.phoneNumber || user.phone || <span className="admin-text-muted">Chưa cập nhật</span>}
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={`admin-role-badge ${hasAdminRole ? 'admin' : 'customer'}`}>
                        {roleLabels[user.role] || user.role || 'Không rõ'}
                      </span>
                      {['Manager', 'Employee', 'Shipper'].includes(user.role) && (
                        <div style={{ marginTop: 4, fontSize: 12, color: '#64748b' }}>
                          {user.branchName ? `${user.branchName}${user.branchCode ? ` (${user.branchCode})` : ''}` : 'Chưa gán chi nhánh'}
                        </div>
                      )}
                      {['Manager', 'Employee', 'Shipper'].includes(user.role) && (
                        <div style={{ marginTop: 3, fontSize: 11, color: Number(user.isVerified) === 1 ? '#15803d' : '#b45309' }}>
                          {Number(user.isVerified) === 1 ? 'OTP đã xác minh' : 'Chờ xác minh OTP'}
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {user.isVip ? (
                         <span className="admin-vip-badge"><MaterialCommunityIcon name="star" size={14} /> VIP ({user.vipTier || 'Gold'})</span>
                      ) : (
                        <span className="admin-regular-badge">Thường</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {isBlocked ? (
                         <span className="admin-status-badge blocked"><MaterialCommunityIcon name="lock" size={14} /> Đã khóa</span>
                      ) : (
                         <span className="admin-status-badge active"><MaterialCommunityIcon name="check-circle-outline" size={14} /> Hoạt động</span>
                      )}
                    </td>
                    <td>
                      <div className="admin-date-text">{formatDate(user.createdAt)}</div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div className="admin-table-actions" onClick={(event) => event.stopPropagation()}>
                        {['Manager', 'Employee', 'Shipper'].includes(user.role) && !isBlocked && Number(user.isVerified) === 1 && (
                          <button
                            type="button"
                            className="admin-btn-action"
                            onClick={() => onManageStaff?.(user)}
                            title="Điều chuyển chi nhánh hoặc đổi vai trò"
                          >
                            Quản lý
                          </button>
                        )}
                        {isBlocked ? (
                          <button
                            type="button"
                            className="admin-btn-action restore"
                            onClick={() => setPendingRestoreUser(user)}
                            title="Khôi phục tài khoản"
                          >
                             <MaterialCommunityIcon name="sync" size={15} />Mở khóa
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="admin-btn-action delete"
                            disabled={hasAdminRole}
                            onClick={() => onRequestBlock(user)}
                            title={hasAdminRole ? 'Không thể khóa tài khoản Admin' : 'Khóa tài khoản'}
                          >
                             <MaterialCommunityIcon name="lock" size={15} />Khóa
                          </button>
                        )}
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
        count={users.length}
        total={total}
        unitLabel="người dùng"
        page={page}
        totalPages={totalPages}
        onPageChange={onPageChange}
        loading={loading}
      />

      <AdminConfirmModal
        isOpen={Boolean(pendingRestoreUser)}
        title="Xác nhận mở khóa tài khoản"
        message={`Bạn có muốn mở khóa tài khoản của “${pendingRestoreUser?.fullName || pendingRestoreUser?.username || 'người dùng này'}” không?`}
        confirmLabel="Xác nhận mở khóa"
        onCancel={() => setPendingRestoreUser(null)}
        onConfirm={() => {
          const user = pendingRestoreUser
          setPendingRestoreUser(null)
          onRestoreUser(user)
        }}
      />
    </div>
  )
}

export default memo(AdminUserTable)
