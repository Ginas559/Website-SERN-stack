import { useEffect, useRef, useState } from 'react'
import branchService from '../services/branchService'
import { useEscapeClose } from '../utils/listSyncHooks'

const initialFormData = {
  fullName: '',
  email: '',
  phone: '',
  address: '',
  cccd: '',
  password: '',
  role: 'Shipper',
  branchId: '',
}

function AdminStaffAccountModal({ isOpen, onClose, onSubmit, initialRole, initialBranchId, notice }) {
  const blankForm = {
    ...initialFormData,
    role: initialRole || initialFormData.role,
    branchId: initialBranchId ? String(initialBranchId) : '',
  }
  const [formData, setFormData] = useState(blankForm)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [branchState, setBranchState] = useState({
    branches: [],
    loading: true,
    error: '',
  })
  const [branchLoadAttempt, setBranchLoadAttempt] = useState(0)
  const submitLockRef = useRef(false)

  useEffect(() => {
    let isCurrent = true

    if (!isOpen) return () => {
      isCurrent = false
    }

    branchService.getAdminBranches()
      .then((response) => {
        if (!isCurrent) return
        if (response?.status !== 'success' || !Array.isArray(response.data)) {
          setBranchState({
            branches: [],
            loading: false,
            error: 'Không thể tải danh sách chi nhánh do dữ liệu phản hồi không hợp lệ.',
          })
          return
        }
        setBranchState({ branches: response.data, loading: false, error: '' })
      })
      .catch((loadError) => {
        if (!isCurrent) return
        setBranchState({
          branches: [],
          loading: false,
          error: loadError.message || 'Không thể tải danh sách chi nhánh.',
        })
      })

    return () => {
      isCurrent = false
    }
  }, [isOpen, branchLoadAttempt])

  const { branches, loading: branchesLoading, error: branchesError } = branchState
  const selectableBranches = branches.filter((branch) => formData.role === 'Manager' || Number(branch.is_active) === 1)

  const handleClose = () => {
    if (submitLockRef.current) return
    setFormData(blankForm)
    setError('')
    setBranchState({ branches: [], loading: true, error: '' })
    onClose()
  }

  useEscapeClose(isOpen, handleClose)

  if (!isOpen) return null

  const handleChange = (event) => {
    const { name, value } = event.target
    setFormData((previous) => {
      const next = { ...previous, [name]: value }
      if (name === 'role' && value !== 'Manager') {
        const selected = branches.find((branch) => Number(branch.id) === Number(previous.branchId))
        if (selected && Number(selected.is_active) !== 1) next.branchId = ''
      }
      return next
    })
    if (name === 'cccd' && value && !/^[0-9]{12}$/.test(value)) {
      setError('CCCD phải gồm đúng 12 chữ số.')
    } else if (error) {
      setError('')
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submitLockRef.current) return
    setError('')

    const cleanFullName = formData.fullName.trim()
    const cleanEmail = formData.email.trim()
    const cleanPhone = formData.phone.trim()
    const cleanAddress = formData.address.trim()
    const branchId = Number(formData.branchId)
    if (
      !formData.branchId
      || !Number.isSafeInteger(branchId)
      || branchId <= 0
      || !selectableBranches.some((branch) => Number(branch.id) === branchId)
    ) {
      setError(formData.role === 'Manager'
        ? 'Vui lòng chọn một chi nhánh hợp lệ.'
        : 'Employee và Shipper chỉ được gán vào chi nhánh đang hoạt động.')
      return
    }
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
        branchId,
      })
      setFormData(blankForm)
      setBranchState({ branches: [], loading: true, error: '' })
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
          {notice && <p className="admin-block-warning-text">{notice}</p>}
          {error && <div className="admin-modal-error-banner" role="alert">{error}</div>}
          {branchesError && (
            <div className="admin-modal-error-banner" role="alert">
              {branchesError}
              <button
                type="button"
                className="admin-btn-secondary"
                onClick={() => {
                  setBranchState({ branches: [], loading: true, error: '' })
                  setBranchLoadAttempt((attempt) => attempt + 1)
                }}
                disabled={branchesLoading || submitting}
              >
                Tải lại chi nhánh
              </button>
            </div>
          )}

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

          <div className="admin-form-group">
            <label className="admin-form-label" htmlFor="staff-branch">Chi nhánh *</label>
            <select
              className="admin-form-select"
              id="staff-branch"
              name="branchId"
              value={formData.branchId}
              onChange={handleChange}
              required
              disabled={branchesLoading || Boolean(branchesError) || branches.length === 0 || submitting}
            >
              <option value="">
                {branchesLoading
                  ? 'Đang tải chi nhánh...'
                  : selectableBranches.length === 0
                    ? (formData.role === 'Manager' ? 'Không có chi nhánh hợp lệ' : 'Không có chi nhánh đang hoạt động')
                    : 'Chọn chi nhánh'}
              </option>
              {selectableBranches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}{Number(branch.is_active) === 1 ? '' : ' (chưa hoạt động)'}
                </option>
              ))}
            </select>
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
            <button
              type="submit"
              className="admin-btn-primary"
              disabled={submitting || branchesLoading || Boolean(branchesError) || selectableBranches.length === 0 || !formData.branchId}
            >
              {submitting ? 'Đang tạo...' : 'Tạo tài khoản'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default AdminStaffAccountModal
