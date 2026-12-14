import { useEffect, useRef, useState } from 'react'
import auditLogService from '../services/auditLogService'
import './AdminAuditLogTable.css'

const ACTIONS = ['', 'CREATE_BOOK', 'UPDATE_BOOK', 'ARCHIVE_BOOK', 'RESTORE_BOOK', 'CREATE_CATEGORY', 'UPDATE_CATEGORY', 'ARCHIVE_CATEGORY', 'RESTORE_CATEGORY', 'CREATE_DISCOUNT', 'UPDATE_DISCOUNT', 'ARCHIVE_DISCOUNT', 'RESTORE_DISCOUNT', 'UPDATE_ORDER_STATUS', 'ASSIGN_ORDER_SHIPPER', 'ARCHIVE_REVIEW', 'RESTORE_REVIEW', 'BLOCK_USER', 'RESTORE_USER', 'CREATE_BRANCH', 'UPDATE_BRANCH', 'ACTIVATE_BRANCH', 'DEACTIVATE_BRANCH', 'ARCHIVE_BRANCH', 'UPDATE_BRANCH_STOCK']
const ENTITIES = ['', 'BOOK', 'CATEGORY', 'DISCOUNT', 'ORDER', 'ORDER_ASSIGNMENT', 'REVIEW', 'USER', 'BRANCH']

function formatDate(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString('vi-VN')
}

function snapshotEntries(value) {
  if (!value) return []
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value
    return Object.entries(parsed || {})
  } catch {
    return [['value', String(value)]]
  }
}

function SnapshotPanel({ value, compareWith, side }) {
  const entries = snapshotEntries(value)
  if (entries.length === 0) return <span className="admin-audit-empty-value">—</span>
  const previous = Object.fromEntries(snapshotEntries(compareWith))
  return (
    <div className="admin-audit-snapshot">
      {entries.map(([key, entry]) => {
        const text = entry === null || entry === undefined ? '—' : String(entry)
        const changed = compareWith !== undefined && String(previous[key] ?? '—') !== text
        const changeClass = changed ? (side === 'before' ? ' is-removed' : ' is-added') : ''
        return <div className={`admin-audit-field${changeClass}`} key={key}>
          <span className="admin-audit-field-key">{key.replaceAll('_', ' ')}</span>
          <span className="admin-audit-field-value">{text}</span>
        </div>
      })}
    </div>
  )
}

function AdminAuditLogTable() {
  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 })
  const [filters, setFilters] = useState({ action: '', entityType: '', from: '', to: '' })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const requestIdRef = useRef(0)

  useEffect(() => {
    const requestId = ++requestIdRef.current
    auditLogService.getAdminAuditLogs({ ...filters, page: pagination.page, limit: pagination.limit })
      .then((result) => {
        if (requestId !== requestIdRef.current) return
        setRows(result.data || [])
        setPagination((current) => ({ ...current, ...(result.pagination || {}) }))
      })
      .catch((requestError) => {
        if (requestId === requestIdRef.current) setError(requestError.response?.data?.message || requestError.message || 'Không thể tải audit log.')
      })
      .finally(() => {
        if (requestId === requestIdRef.current) setLoading(false)
      })
  }, [filters, pagination.page, pagination.limit])

  const updateFilter = (name, value) => {
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, [name]: value }))
  }

  return (
    <section className="admin-audit-panel">
      <div className="admin-section-heading admin-audit-heading">
        <div>
          <span className="admin-eyebrow">LỊCH SỬ THAY ĐỔI</span>
          <h2 className="admin-section-title">Nhật ký quản trị</h2>
        </div>
        <div className="admin-audit-count"><strong>{pagination.total}</strong><span>bản ghi</span></div>
      </div>
      <div className="admin-toolbar admin-audit-filters">
        <label className="admin-audit-filter-field"><span>Hành động</span><select className="admin-select" value={filters.action} onChange={(event) => updateFilter('action', event.target.value)} aria-label="Lọc hành động">
          <option value="">Tất cả hành động</option>
          {ACTIONS.slice(1).map((action) => <option key={action} value={action}>{action}</option>)}
        </select></label>
        <label className="admin-audit-filter-field"><span>Đối tượng</span><select className="admin-select" value={filters.entityType} onChange={(event) => updateFilter('entityType', event.target.value)} aria-label="Lọc đối tượng">
          <option value="">Tất cả đối tượng</option>
          {ENTITIES.slice(1).map((entity) => <option key={entity} value={entity}>{entity}</option>)}
        </select></label>
        <label className="admin-audit-filter-field"><span>Từ ngày</span><span className="admin-audit-date"><input aria-label="Từ ngày" type="date" value={filters.from} onChange={(event) => updateFilter('from', event.target.value)} /></span></label>
        <label className="admin-audit-filter-field"><span>Đến ngày</span><span className="admin-audit-date"><input aria-label="Đến ngày" type="date" value={filters.to} onChange={(event) => updateFilter('to', event.target.value)} /></span></label>
        <button type="button" className="admin-audit-clear" onClick={() => setFilters({ action: '', entityType: '', from: '', to: '' })}>Xóa bộ lọc</button>
      </div>
      {error && <div className="admin-form-error">{error}</div>}
      <div className="admin-table-wrapper">
        <table className="admin-table admin-audit-table">
          <thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Đối tượng</th><th>Trước</th><th>Sau</th></tr></thead>
          <tbody>
            {loading && <tr><td colSpan="6" className="admin-table-empty">Đang tải nhật ký...</td></tr>}
            {!loading && rows.length === 0 && <tr><td colSpan="6" className="admin-table-empty">Chưa có bản ghi audit.</td></tr>}
            {!loading && rows.map((row) => <tr key={row.id}>
              <td>{formatDate(row.createdAt)}</td>
              <td>{row.actor_full_name || row.actor_username || row.actor_user_id || 'Hệ thống'}</td>
              <td><span className="admin-badge success">{row.action}</span></td>
              <td>{row.entity_type} #{row.entity_id || '—'}</td>
              <td><SnapshotPanel value={row.before_data} compareWith={row.after_data} side="before" /></td>
              <td><SnapshotPanel value={row.after_data} compareWith={row.before_data} side="after" /></td>
            </tr>)}
          </tbody>
        </table>
      </div>
      <div className="admin-pagination">
        <button type="button" className="admin-btn-secondary" disabled={pagination.page <= 1 || loading} onClick={() => setPagination((current) => ({ ...current, page: current.page - 1 }))}>Trang trước</button>
        <span>Trang {pagination.page} / {Math.max(1, pagination.totalPages)}</span>
        <button type="button" className="admin-btn-secondary" disabled={loading || pagination.page >= pagination.totalPages} onClick={() => setPagination((current) => ({ ...current, page: current.page + 1 }))}>Trang sau</button>
      </div>
    </section>
  )
}

export default AdminAuditLogTable
