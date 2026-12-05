import { useRef, useState } from 'react'

const initialFormData = {
  fullName: '',
  email: '',
  phone: '',
  address: '',
  cccd: '',
  password: '',
  role: 'Shipper',
}

function AdminStaffAccountModal({ isOpen, onClose, onSubmit }) {
  const [formData, setFormData] = useState(initialFormData)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const submitLockRef = useRef(false)

  if (!isOpen) return null

  const handleChange = (event) => {
    const { name, value } = event.target
    setFormData((previous) => ({ ...previous, [name]: value }))
    if (name === 'cccd' && value && !/^[0-9]{12}$/.test(value)) {
      setError('CCCD phải gồm đúng 12 chữ số.')
    } else if (error) {
      setError('')
    }
  }

  const handleClose = () => {
    if (submitLockRef.current) return
    setFormData(initialFormData)
    setError('')
    onClose()
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submitLockRef.current) return
    setError('')

    const cleanFullName = formData.fullName.trim()
    const cleanEmail = formData.email.trim()
    const cleanPhone = formData.phone.trim()
    const cleanAddress = formData.address.trim()
    if (cleanFullName.length < 2 || cleanFullName.length > 255) {
      setError('Họ tên phải dài từ 2 đến 255 ký tự.')
      return
    }
    if (cleanAddress.length < 2 || cleanAddress.length > 255) {
      setError('Địa chỉ phải dài từ 2 đến 255 ký tự.')
      return
    }
    if (!/^\+?[0-9\s().-]{8,20}$/.test(cleanPhone)) {
      setError('Số điện thoại không hợp lệ.')
      return
    }
    if (!/^[0-9]{12}$/.test(formData.cccd)) {
      setError('CCCD phải gồm đúng 12 chữ số.')
      return
    }
    if (new TextEncoder().encode(formData.password).length > 72) {
      setError('Mật khẩu không được vượt quá 72 byte UTF-8.')
      return
    }
    if (
      formData.password.length < 8
      || !/[A-Z]/.test(formData.password)
      || !/[a-z]/.test(formData.password)
      || !/[0-9]/.test(formData.password)
    ) {
      setError('Mật khẩu cần ít nhất 8 ký tự, gồm chữ hoa, chữ thường và chữ số.')
      return
    }

    submitLockRef.current = true
    setSubmitting(true)
    try {
      await onSubmit({
        ...formData,
        fullName: cleanFullName,
        email: cleanEmail,
        phone: cleanPhone,
        address: cleanAddress,
      })
      setFormData(initialFormData)
      onClose()
    } catch (submitError) {
      setError(submitError.message || 'Không thể tạo tài khoản nhân viên.')
    } finally {
      submitLockRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <div className="admin-modal-overlay">
      <div
        className="admin-modal-box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-staff-account-title"
      >
        <div className="admin-modal-header">
          <h2 className="admin-modal-title" id="admin-staff-account-title">
            Tạo tài khoản nhân viên
          </h2>
          <button
            type="button"
            className="admin-modal-close"
            onClick={handleClose}
            disabled={submitting}
            aria-label="Đóng"
          >
            &times;
          </button>
        </div>

        <form onSubmit={handleSubmit} className="admin-modal-form">
          <p className="admin-block-warning-text">
            Tài khoản sẽ chờ xác minh email. Mã OTP được gửi đến email của nhân viên.
          </p>
          {error && <div className="admin-modal-error-banner" role="alert">{error}</div>}

          <div className="admin-form-row">
            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="staff-full-name">Họ và tên *</label>
              <input
                className="admin-form-input"
                id="staff-full-name"
                name="fullName"
                type="text"
                value={formData.fullName}
                onChange={handleChange}
                minLength="2"
                maxLength="255"
                autoComplete="name"
                required
              />
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="staff-email">Email *</label>
              <input
                className="admin-form-input"
                id="staff-email"
                name="email"
                type="email"
                value={formData.email}
                onChange={handleChange}
                maxLength="255"
                autoComplete="email"
                required
              />
            </div>
          </div>

          <div className="admin-form-row">
            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="staff-phone">Số điện thoại *</label>
              <input
                className="admin-form-input"
                id="staff-phone"
                name="phone"
                type="tel"
                value={formData.phone}
                onChange={handleChange}
                pattern="\+?[0-9\s().-]{8,20}"
                autoComplete="tel"
                required
              />
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="staff-cccd">CCCD *</label>
              <input
                className="admin-form-input"
                id="staff-cccd"
                name="cccd"
                type="text"
                value={formData.cccd}
                onChange={handleChange}
                inputMode="numeric"
                pattern="[0-9]{12}"
                maxLength="12"
                autoComplete="off"
                required
              />
            </div>
          </div>

          <div className="admin-form-group">
            <label className="admin-form-label" htmlFor="staff-address">Địa chỉ *</label>
            <input
              className="admin-form-input"
              id="staff-address"
              name="address"
              type="text"
              value={formData.address}
              onChange={handleChange}
              minLength="2"
              maxLength="255"
              autoComplete="street-address"
              required
            />
          </div>

          <div className="admin-form-row">
            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="staff-password">Mật khẩu *</label>
              <input
                className="admin-form-input"
                id="staff-password"
                name="password"
                type="password"
                value={formData.password}
                onChange={handleChange}
                minLength="8"
                autoComplete="new-password"
                required
              />
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="staff-role">Vai trò *</label>
              <select
                className="admin-form-select"
                id="staff-role"
                name="role"
                value={formData.role}
                onChange={handleChange}
                required
              >
                <option value="Shipper">Shipper</option>
                <option value="Manager">Manager</option>
                <option value="Employee">Employee</option>
              </select>
            </div>
          </div>

          <div className="admin-modal-actions">
            <button
              type="button"
              className="admin-btn-secondary"
              onClick={handleClose}
              disabled={submitting}
            >
              Hủy
            </button>
            <button type="submit" className="admin-btn-primary" disabled={submitting}>
              {submitting ? 'Đang tạo...' : 'Tạo tài khoản'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default AdminStaffAccountModal
