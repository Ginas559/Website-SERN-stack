import { useCallback, useEffect, useRef, useState } from 'react'
import AdminConfirmModal from './AdminConfirmModal'
import { MapPinIcon, MaterialCommunityIcon, RefreshIcon } from './common/Icons'
import branchService from '../services/branchService'
import shippingService from '../services/shippingService'
import LocationPinPicker from './LocationPinPicker'
import './AdminBranchManagement.css'

const HCMC_PROVINCE_ID = 202
const INVENTORY_PAGE_SIZE = 20

function getErrorMessage(error, fallback) {
  return error?.response?.data?.message || error?.message || fallback
}

function needsVerifiedManager(error) {
  return error?.response?.data?.code === 'BRANCH_MANAGER_REQUIRED'
}

function BranchFormModal({ branch, onClose, onSave }) {
  const isEditing = Boolean(branch)
  const initialDistrictName = branch?.district_name ?? branch?.districtName ?? ''
  const initialWardName = branch?.ward_name ?? branch?.wardName ?? ''
  const initialAddressSuffix = [initialWardName, initialDistrictName, 'TP. Hồ Chí Minh']
    .filter(Boolean)
    .join(', ')
  const initialAddress = String(branch?.address || '').trim()
  const initialAddressDetail = initialAddress.endsWith(initialAddressSuffix)
    ? initialAddress.slice(0, -(initialAddressSuffix.length + 2)).trim()
    : initialAddress
  const [form, setForm] = useState({
    code: branch?.code || '',
    name: branch?.name || '',
    addressDetail: isEditing ? initialAddressDetail : '',
    phone: branch?.phone || '',
    districtId: String(branch?.district_id ?? branch?.districtId ?? ''),
    wardCode: String(branch?.ward_code ?? branch?.wardCode ?? ''),
  })
  const initialLat = branch?.lat !== null && branch?.lat !== undefined ? Number(branch.lat) : null
  const initialLng = branch?.lng !== null && branch?.lng !== undefined ? Number(branch.lng) : null
  const [pinLocation, setPinLocation] = useState(
    Number.isFinite(initialLat) && Number.isFinite(initialLng) ? { lat: initialLat, lng: initialLng } : null
  )
  const [districts, setDistricts] = useState([])
  const [wards, setWards] = useState([])
  const [districtsLoading, setDistrictsLoading] = useState(true)
  const [wardsLoading, setWardsLoading] = useState(false)
  const [districtError, setDistrictError] = useState('')
  const [wardError, setWardError] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submitLockRef = useRef(false)

  const loadDistricts = useCallback(async () => {
    try {
      const response = await shippingService.getDistricts(HCMC_PROVINCE_ID)
      setDistricts(Array.isArray(response?.data) ? response.data : [])
      setDistrictError('')
    } catch (loadError) {
      setDistricts([])
      setDistrictError(getErrorMessage(loadError, 'Không thể tải danh sách quận/huyện TP. Hồ Chí Minh.'))
    }
  }, [])

  const loadWards = useCallback(async (districtId) => {
    if (!districtId) {
      setWards([])
      return
    }
    setWardsLoading(true)
    setWardError('')
    try {
      const response = await shippingService.getWards(districtId)
      setWards(Array.isArray(response?.data) ? response.data : [])
    } catch (loadError) {
      setWards([])
      setWardError(getErrorMessage(loadError, 'Không thể tải danh sách phường/xã.'))
    } finally {
      setWardsLoading(false)
    }
  }, [])

  useEffect(() => {
    let current = true
    shippingService.getDistricts(HCMC_PROVINCE_ID)
      .then((response) => {
        if (!current) return null
        setDistricts(Array.isArray(response?.data) ? response.data : [])
        const initialDistrictId = branch?.district_id ?? branch?.districtId
        if (!initialDistrictId) return null
        setWardsLoading(true)
        return shippingService.getWards(initialDistrictId)
          .then((wardResponse) => {
            if (current) setWards(Array.isArray(wardResponse?.data) ? wardResponse.data : [])
          })
          .catch((loadError) => {
            if (current) {
              setWards([])
              setWardError(getErrorMessage(loadError, 'Không thể tải danh sách phường/xã.'))
            }
          })
          .finally(() => {
            if (current) setWardsLoading(false)
          })
      })
      .catch((loadError) => {
        if (current) setDistrictError(getErrorMessage(loadError, 'Không thể tải danh sách quận/huyện TP. Hồ Chí Minh.'))
      })
      .finally(() => {
        if (current) setDistrictsLoading(false)
      })
    return () => { current = false }
  }, [branch?.district_id, branch?.districtId])

  const [addressDirty, setAddressDirty] = useState(false)
  const [debouncedAddressQuery, setDebouncedAddressQuery] = useState('')

  useEffect(() => {
    if (!addressDirty || pinLocation) {
      return undefined
    }
    const district = districts.find((item) => String(item.districtId) === form.districtId)
    const ward = wards.find((item) => String(item.wardCode) === form.wardCode)
    const query = [
      form.addressDetail.trim(),
      ward?.wardName,
      district?.districtName,
      'TP. Hồ Chí Minh',
    ].filter(Boolean).join(', ')
    if (!form.addressDetail.trim() && !ward?.wardName && !district?.districtName) {
      return undefined
    }
    const timer = setTimeout(() => {
      setDebouncedAddressQuery(query)
    }, 450)
    return () => clearTimeout(timer)
  }, [addressDirty, pinLocation, form.addressDetail, form.districtId, form.wardCode, districts, wards])

  const updateField = (event) => {
    const { name, value } = event.target
    setForm((current) => ({
      ...current,
      [name]: value,
      ...(name === 'districtId' ? { wardCode: '' } : {}),
    }))
    if (name === 'districtId' || name === 'wardCode' || name === 'addressDetail') {
      setAddressDirty(true)
      setPinLocation(null)
      setDebouncedAddressQuery('')
    }
    if (name === 'districtId') {
      setWardError('')
      setWards([])
      loadWards(value)
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submitLockRef.current) return
    setError('')
    if (!form.districtId) {
      setError('Vui lòng chọn quận/huyện tại TP. Hồ Chí Minh.')
      return
    }
    if (!form.wardCode) {
      setError('Vui lòng chọn phường/xã thuộc quận/huyện đã chọn.')
      return
    }
    if (!form.addressDetail.trim()) {
      setError('Vui lòng nhập địa chỉ chi tiết của chi nhánh.')
      return
    }
    submitLockRef.current = true
    setSaving(true)
    const district = districts.find((item) => String(item.districtId) === form.districtId)
    const ward = wards.find((item) => String(item.wardCode) === form.wardCode)
    const address = [
      form.addressDetail.trim(),
      ward?.wardName,
      district?.districtName,
      'TP. Hồ Chí Minh'
    ].filter(Boolean).join(', ')
    const payload = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      address,
      phone: form.phone.trim() || null,
      provinceId: HCMC_PROVINCE_ID,
      provinceName: 'TP. Hồ Chí Minh',
      districtId: Number(form.districtId),
      districtName: district?.districtName || branch?.district_name || null,
      wardCode: form.wardCode,
      wardName: ward?.wardName || branch?.ward_name || null,
      ...(pinLocation ? { lat: pinLocation.lat, lng: pinLocation.lng } : {}),
    }
    try {
      await onSave(payload, branch?.id)
      onClose()
    } catch (saveError) {
      setError(getErrorMessage(saveError, 'Không thể lưu chi nhánh.'))
    } finally {
      submitLockRef.current = false
      setSaving(false)
    }
  }

  return (
    <section
      className="admin-table-container branch-editor-panel"
      aria-labelledby="admin-branch-modal-title"
      style={{ marginTop: '20px' }}
    >
      <div className="admin-toolbar branch-inventory-toolbar">
        <div>
          <h2 id="admin-branch-modal-title" className="branch-section-title">
            <MaterialCommunityIcon name="store" size={18} /> {isEditing ? `Chỉnh sửa chi nhánh · ${branch.name}` : 'Thêm chi nhánh'}
          </h2>
          <p className="branch-scope-note">
            <MapPinIcon size={15} /> Hệ thống hiện chỉ hỗ trợ chi nhánh tại TP. Hồ Chí Minh. Chi nhánh mới luôn ở trạng thái chưa hoạt động.
          </p>
        </div>
        <button type="button" className="admin-btn-secondary" onClick={onClose} disabled={saving}>Đóng</button>
      </div>
      <form className="admin-modal-form" onSubmit={handleSubmit} style={{ padding: '20px 24px 24px' }}>
        {error && <div className="admin-form-error" role="alert">{error}</div>}
        {districtError && (
          <div className="admin-form-error" role="alert">
            {districtError}{' '}
            <button type="button" className="branch-inline-retry" onClick={loadDistricts} disabled={districtsLoading}>Tải lại quận/huyện</button>
          </div>
        )}
        {wardError && (
          <div className="admin-form-error" role="alert">
            {wardError}{' '}
            <button type="button" className="branch-inline-retry" onClick={() => loadWards(form.districtId)} disabled={wardsLoading}>Tải lại phường/xã</button>
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 1fr) minmax(380px, 1.35fr)', gap: '28px', alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="admin-form-group" style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label htmlFor="branch-code">Mã chi nhánh *</label>
              <input id="branch-code" name="code" value={form.code} onChange={updateField} maxLength={20} required disabled={saving} placeholder="VD: HCM-01" />
            </div>
            <div className="admin-form-group" style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label htmlFor="branch-name">Tên chi nhánh *</label>
              <input id="branch-name" name="name" value={form.name} onChange={updateField} maxLength={255} required disabled={saving} />
            </div>
            <div className="admin-form-group" style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label htmlFor="branch-address-detail">Số nhà, ngõ/ngách, tên đường cụ thể *</label>
              <input
                id="branch-address-detail"
                name="addressDetail"
                value={form.addressDetail}
                onChange={updateField}
                maxLength={250}
                required
                disabled={saving}
                placeholder="Ví dụ: 223A đường Hoàng Diệu 2"
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div className="admin-form-group" style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label htmlFor="branch-province">Tỉnh / Thành phố *</label>
                <select id="branch-province" className="admin-form-select" value="202" disabled>
                  <option value="202">TP. Hồ Chí Minh</option>
                </select>
              </div>
              <div className="admin-form-group" style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label htmlFor="branch-phone">Số điện thoại</label>
                <input id="branch-phone" name="phone" value={form.phone} onChange={updateField} maxLength={20} disabled={saving} inputMode="tel" />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div className="admin-form-group" style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label htmlFor="branch-district"><MaterialCommunityIcon name="map-marker" size={14} /> Quận/Huyện *</label>
                <select id="branch-district" className="admin-form-select" name="districtId" value={form.districtId} onChange={updateField} required disabled={saving || districtsLoading || districts.length === 0}>
                  <option value="">{districtsLoading ? 'Đang tải quận/huyện...' : 'Chọn quận/huyện'}</option>
                  {districts.map((district) => <option key={district.districtId} value={district.districtId}>{district.districtName}</option>)}
                </select>
              </div>
              <div className="admin-form-group" style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label htmlFor="branch-ward"><MaterialCommunityIcon name="map-marker-alt" size={14} /> Phường/Xã *</label>
                <select id="branch-ward" className="admin-form-select" name="wardCode" value={form.wardCode} onChange={updateField} required disabled={saving || wardsLoading || wards.length === 0 || !form.districtId}>
                  <option value="">{!form.districtId ? 'Chọn quận/huyện trước' : wardsLoading ? 'Đang tải phường/xã...' : 'Chọn phường/xã'}</option>
                  {wards.map((ward) => <option key={ward.wardCode} value={ward.wardCode}>{ward.wardName}</option>)}
                </select>
              </div>
            </div>
          </div>
          <div className="admin-form-group" style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <label>Vị trí chi nhánh trên bản đồ</label>
            <LocationPinPicker
              value={pinLocation}
              onChange={setPinLocation}
              editable={!saving}
              height={400}
              pinLabel={form.name || 'Chi nhánh'}
              pinText="S"
              pinColor="#1a73e8"
              autoSearchQuery={addressDirty && !pinLocation ? debouncedAddressQuery : ''}
              helperText={pinLocation
                ? ''
                : 'Bấm lên bản đồ hoặc tìm tên đường để chấm đúng vị trí cửa hàng tại TP. Hồ Chí Minh.'}
            />
          </div>
        </div>
        <div className="admin-modal-actions" style={{ marginTop: '20px' }}>
          <button type="button" className="admin-btn-secondary" onClick={onClose} disabled={saving}>Hủy</button>
          <button type="submit" className="admin-btn-primary" disabled={saving || districtsLoading || districts.length === 0 || wardsLoading || wards.length === 0}>
            {saving ? 'Đang lưu...' : isEditing ? 'Lưu thay đổi' : 'Tạo chi nhánh'}
          </button>
        </div>
      </form>
    </section>
  )
}

function AdminBranchManagement({ branches = [], loading = false, loadError = '', onRetryLoad, onCreate, onUpdate, onDelete, onError, onNotice, onCreateManager, userRole = 'Admin', readOnlyInventory = false }) {
  // KAN-203: Manager/Employee chỉ xem + vận hành chi nhánh của mình, CRUD chi nhánh là Admin-only
  const canManageBranches = userRole === 'Admin'
  const [editingBranch, setEditingBranch] = useState(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deactivateTarget, setDeactivateTarget] = useState(null)
  const [selectedBranch, setSelectedBranch] = useState(null)
  const [branchActionError, setBranchActionError] = useState('')
  const [managerNeededBranch, setManagerNeededBranch] = useState(null)
  const [busyBranchId, setBusyBranchId] = useState(null)
  const branchLocksRef = useRef(new Set())

  const [inventory, setInventory] = useState([])
  const [inventoryTotal, setInventoryTotal] = useState(0)
  const [inventoryTotalPages, setInventoryTotalPages] = useState(1)
  const [inventoryPage, setInventoryPage] = useState(1)
  const [inventorySearch, setInventorySearch] = useState('')
  const [inventoryQuery, setInventoryQuery] = useState('')
  const [lowStock, setLowStock] = useState(false)
  const [inventoryLoading, setInventoryLoading] = useState(false)
  const [inventoryError, setInventoryError] = useState('')
  const [quantityDrafts, setQuantityDrafts] = useState({})
  const [savingBookId, setSavingBookId] = useState(null)
  const inventoryLockRef = useRef(new Set())
  const activeSelectedBranch = selectedBranch || (!canManageBranches && branches.length > 0 ? branches[0] : null)
  const selectedBranchId = activeSelectedBranch?.id
  const selectedBranchRecord = branches.find((branch) => branch.id === selectedBranchId) || activeSelectedBranch
  const selectedBranchActive = !selectedBranchRecord
    || Number(selectedBranchRecord.is_active ?? selectedBranchRecord.isActive) === 1
    || selectedBranchRecord.is_active === true
    || selectedBranchRecord.isActive === true
  const inventoryNeedsManager = Number(selectedBranchRecord?.staff?.verifiedManagers ?? 0) === 0

  const loadInventory = useCallback(async () => {
    if (!selectedBranchId) return
    setInventoryLoading(true)
    setInventoryError('')
    try {
      const params = {
        page: inventoryPage,
        limit: INVENTORY_PAGE_SIZE,
        ...(inventoryQuery.trim() ? { search: inventoryQuery.trim() } : {}),
        ...(lowStock ? { lowStock: '1' } : {}),
      }
      const response = await branchService.getBranchInventory(selectedBranchId, params)
      const result = response?.data || response || {}
      const items = Array.isArray(result.items) ? result.items : []
      setInventory(items)
      setInventoryTotal(Number(result.total) || 0)
      setInventoryTotalPages(Math.max(1, Number(result.totalPages) || 1))
      setQuantityDrafts(Object.fromEntries(items.map((item) => [item.book_id, String(item.quantity ?? 0)])))
    } catch (loadError) {
      setInventoryError(getErrorMessage(loadError, 'Không thể tải tồn kho chi nhánh.'))
    } finally {
      setInventoryLoading(false)
    }
  }, [selectedBranchId, inventoryPage, inventoryQuery, lowStock])

  useEffect(() => {
    let current = true
    if (!selectedBranchId) return undefined
    const params = {
      page: inventoryPage,
      limit: INVENTORY_PAGE_SIZE,
      ...(inventoryQuery.trim() ? { search: inventoryQuery.trim() } : {}),
      ...(lowStock ? { lowStock: '1' } : {}),
    }
    branchService.getBranchInventory(selectedBranchId, params)
      .then((response) => {
        if (!current) return
        const result = response?.data || response || {}
        const items = Array.isArray(result.items) ? result.items : []
        setInventory(items)
        setInventoryTotal(Number(result.total) || 0)
        setInventoryTotalPages(Math.max(1, Number(result.totalPages) || 1))
        setQuantityDrafts(Object.fromEntries(items.map((item) => [item.book_id, String(item.quantity ?? 0)])))
      })
      .catch((loadError) => {
        if (current) setInventoryError(getErrorMessage(loadError, 'Không thể tải tồn kho chi nhánh.'))
      })
      .finally(() => {
        if (current) setInventoryLoading(false)
      })
    return () => { current = false }
  }, [selectedBranchId, inventoryPage, inventoryQuery, lowStock])

  const openBranchInventory = (branch) => {
    if (branch.id === selectedBranchId) return
    setSelectedBranch(branch)
    setInventoryPage(1)
    setInventorySearch('')
    setLowStock(false)
    setInventory([])
    setInventoryError('')
    setInventoryLoading(true)
  }

  const reportError = (error, fallback) => {
    const message = getErrorMessage(error, fallback)
    setBranchActionError(message)
    onError?.(message)
  }

  const handleSaveBranch = async (payload, branchId) => {
    try {
      if (branchId) await onUpdate(branchId, payload)
      else await onCreate(payload)
      setBranchActionError('')
    } catch (error) {
      onError?.(getErrorMessage(error, 'Không thể lưu chi nhánh.'))
      throw error
    }
  }

  const runBranchAction = async (branchId, action, fallback) => {
    if (branchLocksRef.current.has(branchId)) return false
    branchLocksRef.current.add(branchId)
    setBusyBranchId(branchId)
    setBranchActionError('')
    try {
      await action()
      return true
    } catch (error) {
      reportError(error, fallback)
      return false
    } finally {
      branchLocksRef.current.delete(branchId)
      setBusyBranchId(null)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    const deleted = await runBranchAction(deleteTarget.id, () => onDelete(deleteTarget.id), 'Không thể xóa chi nhánh.')
    if (deleted) setDeleteTarget(null)
  }

  const confirmDeactivate = async () => {
    if (!deactivateTarget) return
    const saved = await runBranchAction(
      deactivateTarget.id,
      () => onUpdate(deactivateTarget.id, { isActive: false }),
      'Không thể cập nhật trạng thái chi nhánh.',
    )
    if (saved) setDeactivateTarget(null)
  }

  const activateBranch = (branch) => {
    setManagerNeededBranch(null)
    return runBranchAction(branch.id, async () => {
      try {
        await onUpdate(branch.id, { isActive: true })
      } catch (error) {
        if (needsVerifiedManager(error)) setManagerNeededBranch(branch)
        throw error
      }
    }, 'Không thể cập nhật trạng thái chi nhánh.')
  }

  const saveQuantity = async (item) => {
    const bookId = item.book_id
    if (inventoryLockRef.current.has(bookId)) return
    const rawQuantity = quantityDrafts[bookId] ?? String(item.quantity ?? 0)
    const quantity = Number(rawQuantity)
    if (!Number.isInteger(quantity) || quantity < 0) {
      setInventoryError('Số lượng tồn kho phải là số nguyên không âm.')
      return
    }
    inventoryLockRef.current.add(bookId)
    setSavingBookId(bookId)
    setInventoryError('')
    try {
      const response = await branchService.updateBranchInventoryItem(selectedBranchId, bookId, quantity)
      const saved = response?.data && typeof response.data === 'object' ? response.data : {}
      const savedQuantity = Number.isInteger(Number(saved.quantity)) ? Number(saved.quantity) : quantity
      const savedTotal = Number.isInteger(Number(saved.total_quantity)) ? Number(saved.total_quantity) : null
      setInventory((current) => current.map((row) => (row.book_id === bookId
        ? { ...row, quantity: savedQuantity, ...(savedTotal !== null ? { total_quantity: savedTotal } : {}) }
        : row)))
      setQuantityDrafts((current) => ({ ...current, [bookId]: String(savedQuantity) }))
      const successMessage = `Đã lưu tồn kho “${item.title}” tại ${activeSelectedBranch?.name || 'chi nhánh'}: ${savedQuantity} cuốn.`
      onNotice?.(successMessage)
    } catch (saveError) {
      const message = getErrorMessage(saveError, 'Không thể cập nhật tồn kho.')
      setInventoryError(message)
      onError?.(message)
    } finally {
      inventoryLockRef.current.delete(bookId)
      setSavingBookId(null)
    }
  }

  return (
    <div className="admin-branch-management">
      <section className="admin-table-container">
        <div className="admin-toolbar branch-toolbar">
          <div>
            <h2 className="branch-section-title"><MaterialCommunityIcon name="store" size={18} /> Chi nhánh</h2>
            <p className="branch-scope-note"><MapPinIcon size={15} /> HCMC only · GHN dùng chung một shop · Không hỗ trợ nhận tại cửa hàng</p>
          </div>
          {canManageBranches && <button type="button" className="admin-btn-primary" onClick={() => { setSelectedBranch(null); setInventory([]); setInventoryError(''); setEditingBranch(null); setCreateOpen(true) }}>+ Thêm chi nhánh</button>}
        </div>
        {loadError && <div className="branch-error-banner" role="alert">{loadError} <button type="button" className="branch-inline-retry" onClick={onRetryLoad} disabled={loading}>Thử tải lại danh sách</button></div>}
        {branchActionError && (
          <div className="branch-error-banner" role="alert">
            {branchActionError}
            {managerNeededBranch && onCreateManager && (
              <>
                {' '}
                <button type="button" className="branch-inline-retry" onClick={() => onCreateManager(managerNeededBranch)}>
                  Tạo tài khoản Manager cho “{managerNeededBranch.name}”
                </button>
              </>
            )}
          </div>
        )}
        <div className="admin-table-wrapper">
          <table className="admin-table branch-table">
            <thead><tr><th>Chi nhánh</th><th>Địa chỉ</th><th>Trạng thái</th><th>Nhân sự</th><th>Thao tác</th></tr></thead>
            <tbody>
              {loading ? <tr><td className="admin-table-empty" colSpan="5">Đang tải danh sách chi nhánh...</td></tr> : loadError && branches.length === 0 ? (
                <tr><td className="admin-table-empty" colSpan="5">Không thể tải chi nhánh. Hãy thử tải lại.</td></tr>
              ) : branches.length === 0 ? (
                <tr><td className="admin-table-empty" colSpan="5">Chưa có chi nhánh.</td></tr>
              ) : branches.map((branch) => {
                const isActive = Number(branch.is_active ?? branch.isActive) === 1 || branch.is_active === true || branch.isActive === true
                const isDefault = Number(branch.is_default ?? branch.isDefault) === 1 || branch.is_default === true || branch.isDefault === true
                const branchBusy = busyBranchId === branch.id
                const staff = branch.staff
                const managerLabel = !staff
                  ? 'Chưa tải được'
                  : staff.verifiedManagers > 0
                    ? `${staff.managerName || 'Manager'}${staff.verifiedManagers > 1 ? ` +${staff.verifiedManagers - 1}` : ''}`
                    : staff.pendingManagers > 0
                      ? `${staff.pendingManagers} Manager chờ xác minh OTP`
                      : 'Chưa có Manager'
                return (
                  <tr key={branch.id}>
                    <td><strong>{branch.name}</strong><div className="admin-text-sub">{branch.code}{isDefault ? ' · Mặc định' : ''}</div></td>
                    <td>{branch.address}<div className="admin-text-sub">{branch.district_name || branch.districtName || 'TP. Hồ Chí Minh'}{branch.phone ? ` · ${branch.phone}` : ''}</div></td>
                    <td><span className={`branch-status ${isActive ? 'active' : 'inactive'}`}>{isActive ? 'Đang hoạt động' : 'Chưa hoạt động'}</span></td>
                    <td>
                      <div className={`branch-staff-manager ${staff && staff.verifiedManagers > 0 ? 'ready' : 'missing'}`}>{managerLabel}</div>
                      {staff && (
                        <div className="admin-text-sub">Employee {staff.employees} · Shipper {staff.shippers}</div>
                      )}
                    </td>
                    <td><div className="branch-row-actions">
                      {canManageBranches && <button type="button" className="admin-btn-action edit" onClick={() => { setSelectedBranch(null); setInventory([]); setInventoryError(''); setEditingBranch(branch); setCreateOpen(false) }}>Sửa</button>}
                      <button type="button" className="admin-btn-action branch-inventory-action" onClick={() => { setCreateOpen(false); setEditingBranch(null); openBranchInventory(branch) }}>Kho hàng</button>
                      {canManageBranches && !isActive && staff && staff.verifiedManagers === 0 && onCreateManager && (
                        <button
                          type="button"
                          className="admin-btn-action branch-manager-action"
                          disabled={branchBusy}
                          title="Tạo tài khoản Manager cho chi nhánh này. Chi nhánh chỉ kích hoạt được sau khi Manager nhập mã OTP gửi qua email."
                          onClick={() => onCreateManager(branch)}
                        >
                          Gán Manager
                        </button>
                      )}
                      {canManageBranches && <button type="button" className="admin-btn-action branch-activation-action" disabled={branchBusy} title={!isActive && staff && staff.verifiedManagers === 0 ? 'Cần đúng 1 Manager đã xác minh OTP cho chi nhánh này — bấm "Gán Manager" để tạo tài khoản.' : undefined} onClick={() => {
                        if (isActive) {
                          setBranchActionError('')
                          setDeactivateTarget(branch)
                          return
                        }
                        activateBranch(branch)
                      }}>{branchBusy ? 'Đang lưu...' : isActive ? 'Tắt' : 'Kích hoạt'}</button>}
                      {canManageBranches && <button type="button" className="admin-btn-action branch-delete-action" disabled={isDefault || branchBusy} title={isDefault ? 'Không thể xóa chi nhánh mặc định' : 'Xóa chi nhánh'} onClick={() => { setBranchActionError(''); setDeleteTarget(branch) }}>Xóa</button>}
                    </div></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {canManageBranches && (createOpen || editingBranch) && <BranchFormModal key={editingBranch ? `edit-${editingBranch.id}` : 'create'} branch={editingBranch} onClose={() => { setCreateOpen(false); setEditingBranch(null) }} onSave={handleSaveBranch} />}

      {activeSelectedBranch && !(canManageBranches && (createOpen || editingBranch)) && (
        <section className="admin-table-container branch-inventory-panel" aria-label={`Tồn kho ${activeSelectedBranch.name}`}>
          <div className="admin-toolbar branch-inventory-toolbar">
            <div><h2 className="branch-section-title"><MaterialCommunityIcon name="warehouse" size={18} /> Tồn kho · {activeSelectedBranch.name}{!selectedBranchActive && ' · chưa hoạt động'}</h2><p className="branch-scope-note">{readOnlyInventory ? 'Bạn chỉ có quyền xem tồn kho chi nhánh, không chỉnh sửa số lượng.' : canManageBranches ? 'Chỉ quản trị viên được phép điều chỉnh số lượng tại chi nhánh.' : 'Bạn được phép điều chỉnh số lượng tại chi nhánh của mình.'}</p></div>
            {canManageBranches && <button type="button" className="admin-btn-secondary" onClick={() => { setSelectedBranch(null); setInventory([]); setInventoryError('') }}>Đóng kho hàng</button>}
          </div>
          {!selectedBranchActive && (
            <div className="branch-inventory-warning" role="status">
              <MaterialCommunityIcon name="lock-outline" size={16} />
              <span>
                Chi nhánh này <strong>chưa hoạt động</strong> nên tồn kho đang bị khoá sửa. Số lượng đang có ở đây chưa được cộng vào “Tổng tồn đang hoạt động” và khách chưa thể đặt hàng từ chi nhánh này.
              </span>
              {canManageBranches && (inventoryNeedsManager && onCreateManager ? (
                <button type="button" className="admin-btn-action branch-manager-action" onClick={() => onCreateManager(selectedBranchRecord)}>Tạo tài khoản Manager</button>
              ) : (
                <button type="button" className="admin-btn-action branch-activation-action" onClick={() => activateBranch(selectedBranchRecord)}>Kích hoạt chi nhánh</button>
              ))}
            </div>
          )}
          <div className="branch-inventory-filters">
            <input className="admin-search-input" type="search" placeholder="Tìm tên sách, tác giả hoặc ISBN..." value={inventorySearch} onChange={(event) => { setInventorySearch(event.target.value); setInventoryPage(1) }} onKeyDown={(event) => { if (event.key === 'Enter') { setInventoryQuery(inventorySearch); setInventoryLoading(true) } }} aria-label="Tìm sách trong tồn kho" />
            <button type="button" className="admin-btn-reset-filters" onClick={() => { setInventoryQuery(inventorySearch); setInventoryPage(1); setInventoryLoading(true) }} disabled={inventoryLoading}>Tìm kiếm</button>
            <label className="branch-low-stock-filter"><input type="checkbox" checked={lowStock} onChange={(event) => { setLowStock(event.target.checked); setInventoryPage(1); setInventoryLoading(true) }} /> Chỉ tồn kho thấp (≤ 5)</label>
            <button type="button" className="admin-btn-reset-filters" onClick={loadInventory} disabled={inventoryLoading}><RefreshIcon size={14} /> Làm mới</button>
          </div>
          {inventoryError && <div className="branch-error-banner" role="alert">{inventoryError} <button type="button" className="branch-inline-retry" onClick={loadInventory} disabled={inventoryLoading}>Thử lại</button></div>}
          <div className="admin-table-wrapper">
            <table className="admin-table branch-inventory-table">
              <thead><tr><th>Sách</th><th>ISBN</th><th>Tồn tại chi nhánh</th><th>Tổng tồn đang hoạt động</th>{!readOnlyInventory && <th>Thao tác</th>}</tr></thead>
              <tbody>
                {inventoryLoading && inventory.length === 0 ? <tr><td colSpan={readOnlyInventory ? 4 : 5} className="admin-table-empty">Đang tải tồn kho...</td></tr> : inventory.length === 0 ? (
                  <tr><td colSpan={readOnlyInventory ? 4 : 5} className="admin-table-empty">{inventoryError ? 'Không thể hiển thị tồn kho.' : 'Không tìm thấy sách phù hợp.'}</td></tr>
                ) : inventory.map((item) => (
                  <tr key={item.book_id}>
                    <td><strong>{item.title}</strong><div className="admin-text-sub">{item.author || 'Chưa rõ tác giả'}</div></td>
                    <td>{item.isbn || '—'}</td>
                    <td><input className="branch-quantity-input" type="number" min="0" step="1" disabled={readOnlyInventory || !selectedBranchActive} title={readOnlyInventory ? 'Employee chỉ xem tồn kho, không chỉnh sửa.' : selectedBranchActive ? undefined : 'Chi nhánh chưa hoạt động nên không chỉnh được tồn kho.'} value={quantityDrafts[item.book_id] ?? item.quantity ?? 0} aria-label={`Tồn kho ${item.title}`} onChange={(event) => setQuantityDrafts((current) => ({ ...current, [item.book_id]: event.target.value }))} /></td>
                    <td>{item.total_quantity ?? '—'}</td>
                    {!readOnlyInventory && <td><button type="button" className="admin-btn-action edit branch-quantity-save" disabled={!selectedBranchActive || savingBookId === item.book_id} title={selectedBranchActive ? undefined : 'Kích hoạt chi nhánh trước khi chỉnh tồn kho.'} onClick={() => saveQuantity(item)}>{savingBookId === item.book_id ? 'Đang lưu...' : 'Lưu tồn kho'}</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="admin-table-footer">
            <span>Hiển thị <strong>{inventory.length}</strong> / <strong>{inventoryTotal}</strong> sách</span>
            <div className="branch-page-actions">
              <button type="button" className="admin-page-btn" disabled={inventoryPage <= 1 || inventoryLoading} onClick={() => { setInventoryLoading(true); setInventoryPage((page) => page - 1) }}>« Trang trước</button>
              <span className="admin-page-current">Trang {inventoryPage} / {inventoryTotalPages}</span>
              <button type="button" className="admin-page-btn" disabled={inventoryPage >= inventoryTotalPages || inventoryLoading} onClick={() => { setInventoryLoading(true); setInventoryPage((page) => page + 1) }}>Trang sau »</button>
            </div>
          </div>
        </section>
      )}

      <AdminConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Xóa chi nhánh"
        message={deleteTarget ? `Bạn có chắc muốn xóa chi nhánh “${deleteTarget.name}”? Máy chủ sẽ từ chối nếu chi nhánh còn nhân viên, đơn hàng chưa hoàn tất hoặc tồn kho dương.` : ''}
        confirmLabel={busyBranchId === deleteTarget?.id ? 'Đang xóa...' : 'Xóa chi nhánh'}
        danger
        onCancel={() => { if (busyBranchId !== deleteTarget?.id) setDeleteTarget(null) }}
        onConfirm={confirmDelete}
      />
      <AdminConfirmModal
        isOpen={Boolean(deactivateTarget)}
        title="Ngừng hoạt động chi nhánh"
        message={deactivateTarget ? `Bạn có chắc muốn ngừng hoạt động chi nhánh “${deactivateTarget.name}”? Tồn kho của chi nhánh này sẽ tách khỏi tổng tồn kho hiển thị, khách không còn chọn được nó khi đặt hàng, và nhân viên nội bộ không thể chuyển vào cho tới khi chi nhánh hoạt động lại.` : ''}
        confirmLabel={busyBranchId === deactivateTarget?.id ? 'Đang lưu...' : 'Ngừng hoạt động'}
        danger
        onCancel={() => { if (busyBranchId !== deactivateTarget?.id) setDeactivateTarget(null) }}
        onConfirm={confirmDeactivate}
      />
    </div>
  )
}

export default AdminBranchManagement
