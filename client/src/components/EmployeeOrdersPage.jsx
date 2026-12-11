import { useCallback, useEffect, useState } from 'react'
import orderService from '../services/orderService'
import './EmployeeOrdersPage.css'

const STATUS_LABELS = {
  0: 'Chờ xử lý',
  1: 'Đã xác nhận',
  2: 'Đang giao',
  3: 'Hoàn thành',
  4: 'Đã hủy',
}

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

export default function EmployeeOrdersPage() {
  const [orders, setOrders] = useState([])
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [statusFilter, setStatusFilter] = useState('all')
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
  const loading = loadedRequestKey !== requestKey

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

  const handleStatusUpdate = async (event) => {
    event.preventDefault()
    if (!selectedOrder) return
    const isPaidVnpay = String(selectedOrder.payment_method || '').toUpperCase() === 'VNPAY' && Number(selectedOrder.status) >= 1
    if (isPaidVnpay && Number(nextStatus) === 4) {
      setMessage('Nhân viên không được hủy đơn VNPAY đã thanh toán.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      const response = await orderService.updateEmployeeOrderStatus(selectedOrder.id, {
        status: Number(nextStatus),
        currentStatus: Number(selectedOrder.status),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      const updated = getData(response)
      setSelectedOrder((current) => ({ ...current, ...updated }))
      setNextStatus(String(updated.status ?? nextStatus))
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

  return (
    <section className="employee-orders-page">
      <header className="employee-orders-header">
        <div>
          <p className="employee-orders-eyebrow">Vận hành chi nhánh</p>
          <h1>Đơn hàng chi nhánh</h1>
          <p>Danh sách chỉ bao gồm đơn được gán cho chi nhánh hiện tại của bạn.</p>
        </div>
        <label className="employee-orders-filter">
          Trạng thái
          <select value={statusFilter} onChange={(event) => { setPage(1); setStatusFilter(event.target.value) }}>
            <option value="all">Tất cả</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </header>

      {error && <div className="employee-orders-alert error" role="alert">{error}</div>}
      {loading ? <div className="employee-orders-empty">Đang tải đơn hàng...</div> : (
        <div className="employee-orders-table-wrap">
          <table className="employee-orders-table">
            <thead><tr><th>Mã đơn hàng</th><th>Ngày tạo</th><th>Người nhận</th><th>Trạng thái</th><th>Tổng tiền</th><th /></tr></thead>
            <tbody>
              {orders.length === 0 ? (
                <tr><td colSpan="6" className="employee-orders-empty">Chi nhánh hiện chưa có đơn hàng phù hợp.</td></tr>
              ) : orders.map((order) => (
                <tr key={order.id}>
                  <td className="employee-order-id">{order.id}</td>
                  <td>{formatDate(order.createdAt)}</td>
                  <td><strong>{order.recipientName || order.receiverName || order.shippingInfo?.receiverName || '—'}</strong><div className="employee-order-branch">{order.branchInfo?.name || order.current_branch_name || 'Chi nhánh'}</div></td>
                  <td><span className={`employee-order-status status-${order.status}`}>{STATUS_LABELS[order.status] || 'Không rõ'}</span></td>
                  <td>{formatMoney(order.total)}</td>
                  <td><button type="button" className="employee-order-open" onClick={() => openOrder(order.id)}>Chi tiết</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {totalPages > 1 && <div className="employee-orders-pagination">
            <button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Trang trước</button>
            <span>Trang {page} / {totalPages}</span>
            <button type="button" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>Trang sau</button>
          </div>}
        </div>
      )}

      {selectedOrderId && <section className="employee-order-detail" aria-live="polite">
        <div className="employee-order-detail-heading">
          <h2>Chi tiết đơn hàng</h2>
          <button type="button" onClick={() => { setSelectedOrderId(''); setSelectedOrder(null); setMessage('') }}>Đóng</button>
        </div>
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
          <form className="employee-order-status-form" onSubmit={handleStatusUpdate}>
            <label htmlFor="employee-order-status">Cập nhật trạng thái</label>
            <div className="employee-order-status-controls">
              <select id="employee-order-status" value={nextStatus} onChange={(event) => setNextStatus(event.target.value)}>
                {Object.entries(STATUS_LABELS).map(([value, label]) => {
                  const isPaidVnpay = String(selectedOrder.payment_method || '').toUpperCase() === 'VNPAY' && Number(selectedOrder.status) >= 1
                  if (Number(value) === 4 && isPaidVnpay) return null
                  return <option key={value} value={value}>{label}</option>
                })}
              </select>
              <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={255} placeholder="Ghi chú (không bắt buộc)" />
              <button type="submit" disabled={saving || Number(nextStatus) === Number(selectedOrder.status)}>{saving ? 'Đang lưu...' : 'Cập nhật'}</button>
            </div>
          </form>
        </>}
        {message && <div className="employee-orders-alert" role="status">{message}</div>}
      </section>}
    </section>
  )
}
