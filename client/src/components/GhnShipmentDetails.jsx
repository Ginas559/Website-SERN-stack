import './GhnShipmentDetails.css'

function formatDateTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date)
}

function formatWeight(weight) {
  if (weight === null || weight === undefined) return null
  return `${Number(weight).toLocaleString('vi-VN')} g`
}

function formatDimensions(data) {
  const dimensions = [data.lengthCm, data.widthCm, data.heightCm]
  if (dimensions.some((value) => value === null || value === undefined || !Number.isFinite(Number(value)))) return null
  return `${data.lengthCm} × ${data.widthCm} × ${data.heightCm} cm`
}

function formatCurrency(value) {
  if (value === null || value === undefined) return null
  return `${Number(value).toLocaleString('vi-VN')} đ`
}

function GhnShipmentDetails({ data, loading = false, error = '', onRefresh, variant = 'customer' }) {
  if (!data && !loading && !error) return null

  return (
    <section className={`ghn-shipment-details ${variant === 'admin' ? 'admin' : 'customer'}`} aria-label="Thông tin vận chuyển GHN">
      <div className="ghn-shipment-details-header">
        <div>
          <h4>Thông tin cập nhật từ GHN</h4>
          {data?.statusLabel && <span className="ghn-shipment-status">{data.statusLabel}</span>}
        </div>
        {onRefresh && (
          <button type="button" className="ghn-shipment-refresh" onClick={onRefresh} disabled={loading}>
            {loading ? 'Đang tải…' : 'Cập nhật'}
          </button>
        )}
      </div>

      {loading && <p className="ghn-shipment-loading" role="status">Đang tải thông tin vận đơn mới nhất…</p>}
      {error && <p className="ghn-shipment-error" role="alert">{error}</p>}

      {data && (
        <>
          <div className="ghn-shipment-grid">
            {data.expectedPickupTime && (
              <div className="ghn-shipment-field">
                <span>Dự kiến lấy</span>
                <strong>{formatDateTime(data.expectedPickupTime)}</strong>
              </div>
            )}
            {data.expectedDeliveryTime && (
              <div className="ghn-shipment-field">
                <span>Dự kiến giao</span>
                <strong>{formatDateTime(data.expectedDeliveryTime)}</strong>
              </div>
            )}
            {formatWeight(data.weightGrams) && (
              <div className="ghn-shipment-field">
                <span>Khối lượng kiện</span>
                <strong>{formatWeight(data.weightGrams)}</strong>
              </div>
            )}
            {formatDimensions(data) && (
              <div className="ghn-shipment-field">
                <span>Kích thước kiện</span>
                <strong>{formatDimensions(data)}</strong>
              </div>
            )}
            {variant === 'admin' && data.codAmount !== null && data.codAmount !== undefined && (
              <div className="ghn-shipment-field">
                <span>GHN thu hộ (COD)</span>
                <strong>{data.codAmount > 0 ? formatCurrency(data.codAmount) : 'Không thu COD'}</strong>
              </div>
            )}
            {variant === 'admin' && formatCurrency(data.shippingFee) && (
              <div className="ghn-shipment-field">
                <span>Cước GHN</span>
                <strong>{formatCurrency(data.shippingFee)}</strong>
              </div>
            )}
          </div>

          {data.items?.length > 0 && (
            <div className="ghn-shipment-items">
              <span className="ghn-shipment-items-title">Nội dung kiện hàng</span>
              <ul>
                {data.items.map((item, index) => (
                  <li key={`${item.name}-${index}`}>
                    <span>{item.name}</span>
                    <strong>×{item.quantity}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.updatedAt && (
            <p className="ghn-shipment-note">GHN cập nhật lúc {formatDateTime(data.updatedAt)}.</p>
          )}
          {(!data.expectedPickupTime || !data.expectedDeliveryTime) && (
            <p className="ghn-shipment-note">Một số mốc thời gian có thể chưa được GHN cung cấp qua API.</p>
          )}
        </>
      )}
    </section>
  )
}

export default GhnShipmentDetails
