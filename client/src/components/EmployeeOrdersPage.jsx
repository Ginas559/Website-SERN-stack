import { useCallback, useEffect, useMemo, useState } from 'react'
import orderService from '../services/orderService'
import StaffWorkspaceHeader from './common/StaffWorkspaceHeader.jsx'
import StaffDetailModal from './common/StaffDetailModal.jsx'
import { MaterialCommunityIcon } from './common/Icons.jsx'
import './EmployeeOrdersPage.css'

const STATUS_LABELS = {
  0: 'Chờ xử lý',
  1: 'Đã xác nhận',
  2: 'Đang giao',
  3: 'Hoàn thành',
  4: 'Đã hủy',
}

const QUICK_FILTERS = [
  { value: 'all', label: 'Tất cả' },
  { value: '0', label: 'Chờ xử lý' },
  { value: '1', label: 'Đã xác nhận' },
  { value: '2', label: 'Đang giao' },
  { value: '3', label: 'Hoàn thành' },
  { value: '4', label: 'Đã hủy' },
]

function getData(response) {
  return response?.data || response || {}
}

function formatMoney(value) {
  return `${Number(value || 0).toLocaleString('vi-VN')} đ`
}

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('vi-VN')
}

function isPaidVnpayOrder(order) {
  return String(order?.payment_method || '').toUpperCase() === 'VNPAY' && Number(order?.status) >= 1
}

function getQuickActions(order) {
  const status = Number(order.status)
  const canCancel = !isPaidVnpayOrder(order)
  if (status === 0) {
    return [
      { target: 1, label: 'Xác nhận đơn', primary: true },
      ...(canCancel ? [{ target: 4, label: 'Hủy đơn', primary: false }] : []),
    ]
  }
  if (status === 1) {
    return [
      { target: 2, label: 'Bắt đầu giao hàng', primary: true },
      ...(canCancel ? [{ target: 4, label: 'Hủy đơn', primary: false }] : []),
    ]
  }
  if (status === 2) {
    return [{ target: 3, label: 'Hoàn thành đơn', primary: true }]
  }
  return []
}

export default function EmployeeOrdersPage({ navigateTo = null, embedded = false, onOpenChat = null, onStatsChange = null }) {
  const [orders, setOrders] = useState([])
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [statusFilter, setStatusFilter] = useState('all')
  const [quickQuery, setQuickQuery] = useState('')
  const [loadedRequestKey, setLoadedRequestKey] = useState('')
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [selectedOrderId, setSelectedOrderId] = useState('')
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [nextStatus, setNextStatus] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  const requestKey = `${page}:${statusFilter}:${refreshKey}`
  const hasLoadedOnce = loadedRequestKey !== ''
  const loading = !hasLoadedOnce || loadedRequestKey !== requestKey
  const refreshing = loading && hasLoadedOnce

  useEffect(() => {
    let current = true
    orderService.getEmployeeOrders({ page, limit: 10, ...(statusFilter !== 'all' ? { status: Number(statusFilter) } : {}) })
      .then((response) => {
        if (!current) return
        const data = getData(response)
        setOrders(data.orders || [])
        setTotalPages(data.totalPages || 1)
        setError('')
        setLoadedRequestKey(requestKey)
      })
      .catch((loadError) => {
        if (!current) return
        setError(loadError.message || 'Không thể tải đơn hàng của chi nhánh.')
        setLoadedRequestKey(requestKey)
      })
    return () => { current = false }
  }, [page, statusFilter, refreshKey, requestKey])

  const openOrder = useCallback(async (orderId) => {
    setSelectedOrderId(orderId)
    setSelectedOrder(null)
    setDetailLoading(true)
    setMessage('')
    try {
      const response = await orderService.getEmployeeOrderDetails(orderId)
      const order = getData(response)
      setSelectedOrder(order)
      setNextStatus(String(order.status))
      setNote('')
    } catch (detailError) {
      setMessage(detailError.message || 'Không thể tải chi tiết đơn hàng.')
    } finally {
      setDetailLoading(false)
    }
  }, [])

  const submitStatusUpdate = async (targetStatus) => {
    if (!selectedOrder) return
    const status = Number(targetStatus)
    if (isPaidVnpayOrder(selectedOrder) && status === 4) {
      setMessage('Nhân viên không được hủy đơn VNPAY đã thanh toán.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      const response = await orderService.updateEmployeeOrderStatus(selectedOrder.id, {
        status,
        currentStatus: Number(selectedOrder.status),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      const updated = getData(response)
      setSelectedOrder((current) => ({ ...current, ...updated }))
      setNextStatus(String(updated.status ?? status))
      setNote('')
      setMessage(response?.message || 'Đã cập nhật trạng thái đơn hàng.')
      setRefreshKey((value) => value + 1)
    } catch (updateError) {
      setMessage(updateError.response?.data?.message || updateError.message || 'Không thể cập nhật trạng thái đơn hàng.')
      if (updateError.status === 409) setRefreshKey((value) => value + 1)
    } finally {
      setSaving(false)
    }
  }

  const handleStatusUpdate = (event) => {
    event.preventDefault()
    submitStatusUpdate(nextStatus)
  }

  const closeDetail = () => {
    setSelectedOrderId('')
    setSelectedOrder(null)
    setMessage('')
  }

  const pageStats = useMemo(() => {
    const countByStatus = (status) => orders.filter((order) => Number(order.status) === status).length
    return [
      { label: 'Tổng trên trang', value: orders.length, tone: 'neutral' },
      { label: 'Chờ xử lý', value: countByStatus(0), tone: 'warning' },
      { label: 'Đang giao', value: countByStatus(2), tone: 'info' },
      { label: 'Hoàn thành', value: countByStatus(3), tone: 'success' },
    ]
  }, [orders])

  useEffect(() => {
    if (typeof onStatsChange !== 'function') return
    onStatsChange(pageStats.map((stat) => ({ label: stat.label, value: stat.value, success: stat.tone === 'success' })))
  }, [pageStats, onStatsChange])

  const visibleOrders = useMemo(() => {
    const query = quickQuery.trim().toLowerCase()
    if (!query) return orders
    return orders.filter((order) => {
      const recipient = order.recipientName || order.receiverName || order.shippingInfo?.receiverName || ''
      return String(order.id).toLowerCase().includes(query) || recipient.toLowerCase().includes(query)
    })
  }, [orders, quickQuery])

  const quickActions = selectedOrder ? getQuickActions(selectedOrder) : []

  const canOpenChat = typeof onOpenChat === 'function' || typeof navigateTo === 'function'
  const openChatTab = () => {
    if (typeof onOpenChat === 'function') onOpenChat()
    else if (typeof navigateTo === 'function') navigateTo({ tab: 'chat' })
  }

  return (
    <section className="employee-orders-page">
      {!embedded && (
        <StaffWorkspaceHeader
          eyebrow="Vận hành chi nhánh"
          title="Đơn hàng chi nhánh"
          titleId="employee-orders-title"
          description="Danh sách chỉ bao gồm đơn được gán cho chi nhánh hiện tại của bạn."
          stats={pageStats}
        />
      )}

      <div className="admin-table-container">
        <div className="admin-toolbar">
          <div className="admin-toolbar-filters">
            <div className="employee-orders-pills" role="group" aria-label="Lọc theo trạng thái">
              {QUICK_FILTERS.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  className={`employee-orders-pill ${statusFilter === filter.value ? 'active' : ''}`}
                  onClick={() => { setPage(1); setStatusFilter(filter.value) }}
                >
                  {filter.label}
                </button>
              ))}
            </div>
            <input
              type="search"
              className="admin-search-input"
              value={quickQuery}
              onChange={(event) => setQuickQuery(event.target.value)}
              placeholder="Lọc nhanh mã đơn hoặc tên người nhận trên trang"
              maxLength="255"
              aria-label="Lọc nhanh đơn hàng trên trang hiện tại"
            />
            <label className="employee-orders-filter">
              Trạng thái
              <select className="admin-filter-select" value={statusFilter} onChange={(event) => { setPage(1); setStatusFilter(event.target.value) }}>
                <option value="all">Tất cả</option>
                {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <div className="admin-toolbar-filters">
            <button type="button" className="admin-btn-secondary" onClick={() => setRefreshKey((value) => value + 1)}>
              <MaterialCommunityIcon name="refresh" size={15} />
              Làm mới
            </button>
            {canOpenChat && (
              <button type="button" className="admin-btn-secondary" onClick={openChatTab}>
                <MaterialCommunityIcon name="message" size={15} />
                Chat tư vấn
              </button>
            )}
          </div>
        </div>

        {error && <div className="employee-orders-alert error" role="alert">{error}</div>}
        <div className={`admin-table-wrapper${refreshing ? ' is-refreshing' : ''}`} aria-busy={loading}>
          <table className="admin-table employee-orders-table">
            <thead><tr><th>Mã đơn hàng</th><th>Ngày tạo</th><th>Người nhận</th><th>Trạng thái</th><th>Tổng tiền</th><th /></tr></thead>
            <tbody>
              {!hasLoadedOnce ? (
                <tr><td colSpan="6" className="employee-orders-empty">Đang tải đơn hàng...</td></tr>
              ) : orders.length === 0 ? (
                <tr><td colSpan="6" className="employee-orders-empty">Chi nhánh hiện chưa có đơn hàng phù hợp.</td></tr>
              ) : visibleOrders.length === 0 ? (
                <tr><td colSpan="6" className="employee-orders-empty">Không có đơn khớp bộ lọc nhanh trên trang này.</td></tr>
              ) : visibleOrders.map((order) => (
                <tr key={order.id}>
                  <td className="employee-order-id">{order.id}</td>
                  <td>{formatDate(order.createdAt)}</td>
                  <td><strong>{order.recipientName || order.receiverName || order.shippingInfo?.receiverName || '—'}</strong><div className="employee-order-branch">{order.branchInfo?.name || order.current_branch_name || 'Chi nhánh'}</div></td>
                  <td><span className={`employee-order-status status-${order.status}`}>{STATUS_LABELS[order.status] || 'Không rõ'}</span></td>
                  <td>{formatMoney(order.total)}</td>
                  <td><div className="admin-table-actions"><button type="button" className="admin-btn-action detail" onClick={() => openOrder(order.id)}>Chi tiết</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="admin-pagination">
            <div className="admin-pagination-info">Hiển thị <strong>{visibleOrders.length}</strong> đơn hàng trên trang</div>
            <div className="admin-pagination-controls">
              <button type="button" className="admin-btn-secondary" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Trang trước</button>
              <span className="admin-page-current">Trang {page} / {totalPages}</span>
              <button type="button" className="admin-btn-secondary" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>Trang sau</button>
            </div>
          </div>
        )}
      </div>

      <StaffDetailModal open={Boolean(selectedOrderId)} title="Chi tiết đơn hàng" onClose={closeDetail}>
        {detailLoading ? <p>Đang tải chi tiết...</p> : selectedOrder && <>
          <p><strong>Mã:</strong> {selectedOrder.id}</p>
          <p><strong>Chi nhánh xử lý:</strong> {selectedOrder.branchInfo?.name || selectedOrder.current_branch_name || 'Chi nhánh'}{selectedOrder.branchInfo?.code || selectedOrder.current_branch_code ? ` (${selectedOrder.branchInfo?.code || selectedOrder.current_branch_code})` : ''} · {selectedOrder.branchInfo?.address || selectedOrder.current_branch_address || 'Địa chỉ chi nhánh chưa có trong đơn cũ'}</p>
          <p><strong>Người nhận:</strong> {selectedOrder.recipientName || selectedOrder.receiverName || '—'} · {selectedOrder.recipientPhone || selectedOrder.phone || '—'}</p>
          <p><strong>Địa chỉ:</strong> {selectedOrder.shippingAddress || selectedOrder.address || '—'}</p>
          <p><strong>Thanh toán:</strong> {selectedOrder.payment_method || '—'} · <strong>Tổng:</strong> {formatMoney(selectedOrder.total)}</p>
          <h3>Sản phẩm</h3>
          <ul className="employee-order-items">{(selectedOrder.items || []).map((item) => <li key={`${item.book_id}-${item.order_id}`}>
            <span>{item.book_title || item.title || `Sách #${item.book_id}`} × {item.quantity}</span>
            <span>{formatMoney(item.total)}</span>
          </li>)}</ul>
          {quickActions.length > 0 && (
            <div className="employee-order-quick-actions">
              <p className="employee-order-quick-actions__label">Thao tác nhanh</p>
              <div className="employee-order-quick-actions__buttons">
                {quickActions.map((action) => (
                  <button
                    key={`${action.target}-${action.label}`}
                    type="button"
                    className={`employee-order-quick-action ${action.primary ? 'primary' : 'secondary'}`}
                    disabled={saving}
                    onClick={() => submitStatusUpdate(action.target)}
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <form className="employee-order-status-form" onSubmit={handleStatusUpdate}>
            <label htmlFor="employee-order-status">Cập nhật trạng thái</label>
            <div className="employee-order-status-controls">
              <select id="employee-order-status" value={nextStatus} onChange={(event) => setNextStatus(event.target.value)}>
                {Object.entries(STATUS_LABELS).map(([value, label]) => {
                  if (Number(value) === 4 && isPaidVnpayOrder(selectedOrder)) return null
                  return <option key={value} value={value}>{label}</option>
                })}
              </select>
              <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={255} placeholder="Ghi chú (không bắt buộc)" />
              <button type="submit" disabled={saving || Number(nextStatus) === Number(selectedOrder.status)}>{saving ? 'Đang lưu...' : 'Cập nhật'}</button>
            </div>
          </form>
        </>}
        {message && <div className="employee-orders-alert" role="status">{message}</div>}
      </StaffDetailModal>
    </section>
  )
}
