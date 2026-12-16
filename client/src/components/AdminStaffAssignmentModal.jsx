import { useEffect, useMemo, useState } from 'react'
import userService from '../services/userService'
import { useEscapeClose } from '../utils/listSyncHooks'

const STAFF_ROLES = new Set(['Manager', 'Employee', 'Shipper'])

function getRows(response) {
  return response?.users || response?.data?.users || []
}

function AdminStaffAssignmentModal({ isOpen, user, branches = [], onClose, onSubmit }) {
  const [action, setAction] = useState('transfer')
  const [branchId, setBranchId] = useState('')
  const [role, setRole] = useState(() => user?.role || '')
  const [reason, setReason] = useState('')
  const [sourceReplacementManagerId, setSourceReplacementManagerId] = useState('')
  const [destinationManagerId, setDestinationManagerId] = useState('')
  const [replacementManagerId, setReplacementManagerId] = useState('')
  const [employees, setEmployees] = useState([])
  const [destinationManagers, setDestinationManagers] = useState([])
  const [loadedOptionsKey, setLoadedOptionsKey] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const sourceBranch = useMemo(
    () => branches.find((branch) => Number(branch.id) === Number(user?.branch_id)),
    [branches, user?.branch_id]
  )
  const destinationBranch = useMemo(
    () => branches.find((branch) => Number(branch.id) === Number(branchId)),
    [branches, branchId]
  )
  const activeBranches = branches.filter((branch) => Number(branch.is_active) === 1)
  const optionsRequestKey = isOpen && user ? `${user.id}:${branchId}` : ''
  const loadingOptions = Boolean(optionsRequestKey && loadedOptionsKey !== optionsRequestKey)

  useEffect(() => {
    if (!isOpen || !user || !STAFF_ROLES.has(user.role)) return undefined
    let isCurrent = true
    const requests = [
      userService.getAdminUsers({ role: 'Employee', branchId: user.branch_id, isDelete: 0, isVerified: 1, page: 1, limit: 100 }),
      branchId ? userService.getAdminUsers({ role: 'Manager', branchId, isDelete: 0, isVerified: 1, page: 1, limit: 100 }) : Promise.resolve({ users: [] }),
    ]
    Promise.all(requests)
      .then(([employeeResponse, managerResponse]) => {
        if (!isCurrent) return
        setEmployees(getRows(employeeResponse).filter((candidate) => candidate.id !== user.id))
        setDestinationManagers(getRows(managerResponse).filter((candidate) => candidate.id !== user.id))
      })
      .catch((loadError) => {
        if (isCurrent) setError(loadError.message || 'Không thể tải lựa chọn nhân sự thay thế.')
      })
      .finally(() => {
        if (isCurrent) setLoadedOptionsKey(optionsRequestKey)
      })
    return () => { isCurrent = false }
  }, [isOpen, user, branchId, optionsRequestKey])

  useEscapeClose(isOpen, onClose)

  if (!isOpen || !user || !STAFF_ROLES.has(user.role)) return null

  const sourceNeedsReplacement = user.role === 'Manager' && Number(sourceBranch?.is_active) === 1
  const roleNeedsReplacement = action === 'role' && user.role === 'Manager' && role !== 'Manager' && Number(sourceBranch?.is_active) === 1

  const handleSubmit = async (event) => {
    event.preventDefault()
    const cleanReason = reason.trim()
    if (!cleanReason) {
      setError('Vui lòng ghi lý do thao tác.')
      return
    }
    if (action === 'transfer') {
      if (!branchId || Number(branchId) === Number(user.branch_id) || !destinationBranch) {
        setError('Vui lòng chọn chi nhánh đích đang hoạt động và khác chi nhánh hiện tại.')
        return
      }
      if (user.role === 'Manager' && !destinationManagerId) {
        setError('Chọn Manager hiện tại của chi nhánh đích để thay thế.')
        return
      }
      if (sourceNeedsReplacement && !sourceReplacementManagerId) {
        setError('Chi nhánh nguồn đang hoạt động; cần chọn Employee thay Manager.')
        return
      }
    } else {
      if (role === user.role) {
        setError('Vai trò được chọn đang là vai trò hiện tại.')
        return
      }
      if (roleNeedsReplacement && !replacementManagerId) {
        setError('Chi nhánh đang hoạt động; cần chọn Employee thay Manager hiện tại.')
        return
      }
    }

    setSubmitting(true)
    setError('')
    try {
      if (action === 'transfer') {
        await onSubmit('transfer', {
          branchId: Number(branchId),
          reason: cleanReason,
          ...(user.role === 'Manager' ? {
            destinationManagerId,
            ...(sourceReplacementManagerId ? { sourceReplacementManagerId } : {}),
          } : {}),
        })
      } else {
        await onSubmit('role', {
          role,
          reason: cleanReason,
          ...(replacementManagerId ? { replacementManagerId } : {}),
        })
      }
    } catch (submitError) {
      setError(submitError.response?.data?.message || submitError.message || 'Không thể cập nhật nhân viên.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="admin-modal-overlay">
      <div className="admin-modal-box" role="dialog" aria-modal="true" aria-labelledby="staff-assignment-title">
        <div className="admin-modal-header">
          <h2 className="admin-modal-title" id="staff-assignment-title">Quản lý phân công nhân viên</h2>
          <button type="button" className="admin-modal-close" onClick={onClose} disabled={submitting} aria-label="Đóng">&times;</button>
        </div>
        <form className="admin-modal-form" onSubmit={handleSubmit}>
          <p><strong>{user.full_name || user.fullName || user.email}</strong> — {user.role} — {sourceBranch?.name || 'Chưa rõ chi nhánh'}</p>
          <div className="admin-form-group">
            <label htmlFor="staff-assignment-action">Thao tác</label>
            <select id="staff-assignment-action" className="admin-form-select" value={action} onChange={(event) => { setAction(event.target.value); setError('') }} disabled={submitting}>
              <option value="transfer">Điều chuyển chi nhánh</option>
              <option value="role">Đổi vai trò</option>
            </select>
          </div>

          {action === 'transfer' ? (
            <>
              <div className="admin-form-group">
                <label htmlFor="staff-transfer-branch">Chi nhánh đích</label>
                <select id="staff-transfer-branch" className="admin-form-select" value={branchId} onChange={(event) => { setBranchId(event.target.value); setDestinationManagerId(''); setError('') }} disabled={submitting}>
                  <option value="">Chọn chi nhánh đang hoạt động</option>
                  {activeBranches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} ({branch.code})</option>)}
                </select>
              </div>
              {user.role === 'Manager' && (
                <>
                  {sourceNeedsReplacement && (
                    <div className="admin-form-group">
                      <label htmlFor="source-replacement-manager">Employee thay Manager tại chi nhánh nguồn</label>
                      <select id="source-replacement-manager" className="admin-form-select" value={sourceReplacementManagerId} onChange={(event) => setSourceReplacementManagerId(event.target.value)} disabled={loadingOptions || submitting}>
                        <option value="">Chọn Employee đã xác minh</option>
                        {employees.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.full_name || candidate.email}</option>)}
                      </select>
                    </div>
                  )}
                  <div className="admin-form-group">
                    <label htmlFor="destination-manager">Manager hiện tại tại chi nhánh đích</label>
                    <select id="destination-manager" className="admin-form-select" value={destinationManagerId} onChange={(event) => setDestinationManagerId(event.target.value)} disabled={loadingOptions || submitting || !branchId}>
                      <option value="">Chọn Manager cần thay bằng người điều chuyển</option>
                      {destinationManagers.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.full_name || candidate.email}</option>)}
                    </select>
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              <div className="admin-form-group">
                <label htmlFor="staff-new-role">Vai trò mới</label>
                <select id="staff-new-role" className="admin-form-select" value={role} onChange={(event) => { setRole(event.target.value); setError('') }} disabled={submitting}>
                  <option value="Manager">Manager</option>
                  <option value="Employee">Employee</option>
                  <option value="Shipper">Shipper</option>
                </select>
              </div>
              {roleNeedsReplacement && (
                <div className="admin-form-group">
                  <label htmlFor="role-replacement-manager">Employee thay Manager</label>
                  <select id="role-replacement-manager" className="admin-form-select" value={replacementManagerId} onChange={(event) => setReplacementManagerId(event.target.value)} disabled={loadingOptions || submitting}>
                    <option value="">Chọn Employee đã xác minh cùng chi nhánh</option>
                    {employees.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.full_name || candidate.email}</option>)}
                  </select>
                </div>
              )}
            </>
          )}

          <div className="admin-form-group">
            <label htmlFor="staff-assignment-reason">Lý do (bắt buộc)</label>
            <textarea id="staff-assignment-reason" className="admin-form-input" rows="3" maxLength="1000" value={reason} onChange={(event) => setReason(event.target.value)} disabled={submitting} />
          </div>
          {user.role === 'Shipper' && action === 'transfer' && <p className="admin-block-warning-text">Shipper có assignment chưa hoàn thành sẽ không thể điều chuyển.</p>}
          {error && <div className="admin-form-error" role="alert">{error}</div>}
          <div className="admin-modal-actions">
            <button type="button" className="admin-btn-secondary" onClick={onClose} disabled={submitting}>Hủy</button>
            <button type="submit" className="admin-btn-primary" disabled={submitting || loadingOptions}>{submitting ? 'Đang lưu...' : 'Lưu thay đổi'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default AdminStaffAssignmentModal
