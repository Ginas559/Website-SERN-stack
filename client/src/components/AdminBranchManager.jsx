import { useState, useEffect, useCallback, useMemo } from 'react'
import branchService from '../services/branchService'
import shippingService from '../services/shippingService'
import './AdminBranchManager.css'

const HCM_PROVINCE_ID = 202

const EMPTY_FORM = {
  code: '',
  name: '',
  address: '',
  phone: '',
  districtId: '',
  wardCode: '',
  isActive: true,
}

export default function AdminBranchManager({
  currentUser = null,
  branches: propBranches = [],
  onBranchesChanged = null,
  showToast,
}) {
  const userBranchId = currentUser?.branch_id ?? null
  const isGlobalAdmin = currentUser
    ? currentUser.isGlobalAdmin !== false && (userBranchId === null || userBranchId === undefined)
    : true

  const branches = propBranches
  const [districts, setDistricts] = useState([])
  const [wards, setWards] = useState([])
  const [formOpen, setFormOpen] = useState(false)
  const [editingBranch, setEditingBranch] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [savingBranch, setSavingBranch] = useState(false)

  const [manualSelectedBranchId, setManualSelectedBranchId] = useState('')
  const selectedBranchId = useMemo(() => {
    if (!isGlobalAdmin && userBranchId) {
      return String(userBranchId)
    }
    if (manualSelectedBranchId && branches.some((b) => String(b.id) === String(manualSelectedBranchId))) {
      return manualSelectedBranchId
    }
    return branches.length > 0 ? String(branches[0].id) : ''
  }, [isGlobalAdmin, userBranchId, manualSelectedBranchId, branches])

  const [inventorySearch, setInventorySearch] = useState('')
  const [inventoryItems, setInventoryItems] = useState([])
  const [loadingInventory, setLoadingInventory] = useState(false)
  const [stockDrafts, setStockDrafts] = useState({})
  const [savingBookId, setSavingBookId] = useState(null)
  const [refreshInventoryTick, setRefreshInventoryTick] = useState(0)

  const notify = useCallback((message, type = 'info') => {
    if (typeof showToast === 'function') {
      showToast(message, type)
    }
  }, [showToast])

  useEffect(() => {
    if (!isGlobalAdmin) return
    shippingService.getDistricts(HCM_PROVINCE_ID)
      .then((res) => {
        const list = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : [])
        setDistricts(list)
      })
      .catch(() => {})
  }, [isGlobalAdmin])

  useEffect(() => {
    if (!form.districtId) return
    let active = true
    shippingService.getWards(Number(form.districtId))
      .then((res) => {
        if (!active) return
        const list = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : [])
        setWards(list)
      })
      .catch(() => {
        if (active) setWards([])
      })
    return () => {
      active = false
    }
  }, [form.districtId])

  useEffect(() => {
    if (!selectedBranchId) return
    let active = true
    Promise.resolve()
      .then(() => {
        if (!active) return
        setLoadingInventory(true)
        return branchService.adminGetInventory(Number(selectedBranchId), {
          search: inventorySearch.trim() || undefined,
          limit: 50,
        })
      })
      .then((res) => {
        if (!active || !res) return
        const payload = res?.data || res || {}
        const items = payload.items || []
        setInventoryItems(items)
        const nextDrafts = {}
        for (const item of items) {
          nextDrafts[item.book_id] = String(item.quantity ?? 0)
        }
        setStockDrafts(nextDrafts)
      })
      .catch((err) => {
        if (!active) return
        notify(err.response?.data?.message || err.message || 'Không thể tải tồn kho chi nhánh.', 'error')
      })
      .finally(() => {
        if (active) setLoadingInventory(false)
      })
    return () => {
      active = false
    }
  }, [selectedBranchId, inventorySearch, notify, refreshInventoryTick])

  const openCreateForm = () => {
    setEditingBranch(null)
    setWards([])
    setForm(EMPTY_FORM)
    setFormOpen(true)
  }

  const openEditForm = (branch) => {
    setEditingBranch(branch)
    setWards([])
    setForm({
      code: branch.code || '',
      name: branch.name || '',
      address: branch.address || '',
      phone: branch.phone || '',
      districtId: branch.district_id ? String(branch.district_id) : '',
      wardCode: branch.ward_code || '',
      isActive: Boolean(branch.is_active),
    })
    setFormOpen(true)
  }

  const handleSaveBranch = async (e) => {
    e.preventDefault()
    setSavingBranch(true)
    try {
      const payload = {
        code: form.code.trim(),
        name: form.name.trim(),
        address: form.address.trim(),
        phone: form.phone.trim() || null,
        provinceId: HCM_PROVINCE_ID,
        districtId: Number(form.districtId),
        wardCode: form.wardCode || null,
        isActive: Boolean(form.isActive),
      }
      if (editingBranch) {
        await branchService.adminUpdateBranch(editingBranch.id, payload)
        notify('Cập nhật chi nhánh thành công.', 'success')
      } else {
        await branchService.adminCreateBranch(payload)
        notify('Tạo chi nhánh mới thành công.', 'success')
      }
      setFormOpen(false)
      setEditingBranch(null)
      if (typeof onBranchesChanged === 'function') {
        onBranchesChanged()
      }
    } catch (err) {
      notify(err.response?.data?.message || err.message || 'Không thể lưu chi nhánh.', 'error')
    } finally {
      setSavingBranch(false)
    }
  }

  const handleDeleteBranch = async (branch) => {
    if (!window.confirm(`Bạn có chắc chắn muốn xóa chi nhánh "${branch.name}" (${branch.code})?`)) {
      return
    }
    try {
      await branchService.adminDeleteBranch(branch.id)
      notify('Đã xóa chi nhánh.', 'success')
      if (typeof onBranchesChanged === 'function') {
        onBranchesChanged()
      }
    } catch (err) {
      notify(err.response?.data?.message || err.message || 'Không thể xóa chi nhánh.', 'error')
    }
  }

  const handleSaveStock = async (bookId) => {
    const qty = Number(stockDrafts[bookId])
    if (!Number.isInteger(qty) || qty < 0) {
      notify('Số lượng tồn kho phải là số nguyên không âm.', 'warning')
      return
    }
    setSavingBookId(bookId)
    try {
      await branchService.adminUpdateInventoryItem(Number(selectedBranchId), bookId, qty)
      notify('Cập nhật tồn kho thành công.', 'success')
      setRefreshInventoryTick((t) => t + 1)
    } catch (err) {
      notify(err.response?.data?.message || err.message || 'Không thể cập nhật tồn kho.', 'error')
    } finally {
      setSavingBookId(null)
    }
  }

  return (
    <div className="branch-manager-root">
      {isGlobalAdmin ? (
        <div className="branch-manager-card">
          <div className="branch-manager-header">
            <div>
              <h2 className="branch-manager-title">Danh sách Chi nhánh (TP. Hồ Chí Minh)</h2>
              <p className="branch-manager-subtitle">
                Admin tổng quản lý các chi nhánh trong TP.HCM. Chi nhánh mặc định CN01 không thể xóa hoặc tắt.
              </p>
            </div>
            <button type="button" className="branch-btn-primary" onClick={openCreateForm}>
              + Thêm chi nhánh
            </button>
          </div>

          {formOpen ? (
            <form className="branch-form-panel" onSubmit={handleSaveBranch}>
              <div className="branch-form-grid">
                <div className="branch-form-field">
                  <label htmlFor="branch-code">Mã chi nhánh</label>
                  <input
                    id="branch-code"
                    required
                    value={form.code}
                    onChange={(e) => setForm((prev) => ({ ...prev, code: e.target.value }))}
                    placeholder="VD: CN02"
                  />
                </div>
                <div className="branch-form-field">
                  <label htmlFor="branch-name">Tên chi nhánh</label>
                  <input
                    id="branch-name"
                    required
                    value={form.name}
                    onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="VD: Chi nhánh Quận 1"
                  />
                </div>
                <div className="branch-form-field">
                  <label htmlFor="branch-phone">Số điện thoại</label>
                  <input
                    id="branch-phone"
                    value={form.phone}
                    onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
                    placeholder="VD: 0901234567"
                  />
                </div>
                <div className="branch-form-field">
                  <label htmlFor="branch-province">Tỉnh / Thành phố</label>
                  <input id="branch-province" value="TP. Hồ Chí Minh" disabled />
                </div>
                <div className="branch-form-field">
                  <label htmlFor="branch-district">Quận / Huyện</label>
                  <select
                    id="branch-district"
                    required
                    value={form.districtId}
                    onChange={(e) => {
                      const nextDistrictId = e.target.value
                      if (!nextDistrictId) setWards([])
                      setForm((prev) => ({ ...prev, districtId: nextDistrictId, wardCode: '' }))
                    }}
                  >
                    <option value="">-- Chọn Quận/Huyện --</option>
                    {districts.map((d) => (
                      <option key={d.districtId} value={d.districtId}>
                        {d.districtName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="branch-form-field">
                  <label htmlFor="branch-ward">Phường / Xã</label>
                  <select
                    id="branch-ward"
                    value={form.wardCode}
                    onChange={(e) => setForm((prev) => ({ ...prev, wardCode: e.target.value }))}
                  >
                    <option value="">-- Chọn Phường/Xã --</option>
                    {wards.map((w) => (
                      <option key={w.wardCode} value={w.wardCode}>
                        {w.wardName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="branch-form-field">
                  <label htmlFor="branch-address">Số nhà, tên đường</label>
                  <input
                    id="branch-address"
                    required
                    value={form.address}
                    onChange={(e) => setForm((prev) => ({ ...prev, address: e.target.value }))}
                    placeholder="VD: Số 1 Võ Văn Ngân"
                  />
                </div>
                <div className="branch-form-field">
                  <label htmlFor="branch-active">Trạng thái</label>
                  <select
                    id="branch-active"
                    value={form.isActive ? '1' : '0'}
                    disabled={Boolean(editingBranch?.is_default)}
                    onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.value === '1' }))}
                  >
                    <option value="1">Đang hoạt động</option>
                    <option value="0">Tạm ngưng</option>
                  </select>
                </div>
              </div>
              <div className="branch-form-actions">
                <button type="button" className="branch-btn-secondary" onClick={() => setFormOpen(false)}>
                  Hủy
                </button>
                <button type="submit" className="branch-btn-primary" disabled={savingBranch}>
                  {savingBranch ? 'Đang lưu...' : 'Lưu chi nhánh'}
                </button>
              </div>
            </form>
          ) : null}

          <div className="branch-table-wrap">
            <table className="branch-table">
              <thead>
                <tr>
                  <th>Mã</th>
                  <th>Tên chi nhánh</th>
                  <th>Địa chỉ</th>
                  <th>Khu vực</th>
                  <th>SĐT</th>
                  <th>Trạng thái</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {branches.length === 0 ? (
                  <tr>
                    <td colSpan={7}>Chưa có chi nhánh nào.</td>
                  </tr>
                ) : (
                  branches.map((branch) => (
                    <tr key={branch.id}>
                      <td>
                        <strong>{branch.code}</strong>{' '}
                        {branch.is_default ? <span className="branch-badge default">Mặc định</span> : null}
                      </td>
                      <td>{branch.name}</td>
                      <td>{branch.address}</td>
                      <td>
                        {[branch.ward_name, branch.district_name].filter(Boolean).join(', ') || 'TP. Hồ Chí Minh'}
                      </td>
                      <td>{branch.phone || '-'}</td>
                      <td>
                        <span className={`branch-badge ${branch.is_active ? 'active' : 'inactive'}`}>
                          {branch.is_active ? 'Hoạt động' : 'Tạm ngưng'}
                        </span>
                      </td>
                      <td>
                        <div className="branch-actions-cell">
                          <button type="button" className="branch-btn-secondary" onClick={() => openEditForm(branch)}>
                            Sửa
                          </button>
                          <button
                            type="button"
                            className="branch-btn-danger"
                            disabled={Boolean(branch.is_default)}
                            onClick={() => handleDeleteBranch(branch)}
                          >
                            Xóa
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="branch-manager-card">
        <div className="branch-manager-header">
          <div>
            <h2 className="branch-manager-title">Tồn kho Sách theo Chi nhánh</h2>
            <p className="branch-manager-subtitle">
              Cập nhật số lượng tồn kho tại từng chi nhánh; tổng tồn kho hệ thống sẽ tự động đồng bộ.
            </p>
          </div>
        </div>

        <div className="branch-inventory-toolbar">
          <select
            className="branch-inventory-select"
            aria-label="Chọn chi nhánh quản lý kho"
            value={selectedBranchId}
            disabled={!isGlobalAdmin}
            onChange={(e) => setManualSelectedBranchId(e.target.value)}
          >
            {branches.map((branch) => (
              <option key={branch.id} value={String(branch.id)}>
                {branch.code} — {branch.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="branch-inventory-search"
            placeholder="Tìm sách theo tên, tác giả hoặc ISBN..."
            value={inventorySearch}
            onChange={(e) => setInventorySearch(e.target.value)}
          />
        </div>

        <div className="branch-table-wrap">
          <table className="branch-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Tên sách</th>
                <th>ISBN</th>
                <th>Tổng chuỗi</th>
                <th>Tồn tại chi nhánh</th>
                <th>Lưu</th>
              </tr>
            </thead>
            <tbody>
              {loadingInventory ? (
                <tr>
                  <td colSpan={6}>Đang tải tồn kho...</td>
                </tr>
              ) : inventoryItems.length === 0 ? (
                <tr>
                  <td colSpan={6}>Không có dữ liệu sách.</td>
                </tr>
              ) : (
                inventoryItems.map((item) => (
                  <tr key={item.book_id}>
                    <td>#{item.book_id}</td>
                    <td>
                      <strong>{item.title}</strong>
                      <div className="branch-manager-subtitle">{item.author}</div>
                    </td>
                    <td>{item.isbn || '-'}</td>
                    <td>{item.total_quantity}</td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        className="branch-stock-input"
                        aria-label={`Tồn kho ${item.title}`}
                        value={stockDrafts[item.book_id] ?? String(item.quantity ?? 0)}
                        onChange={(e) => setStockDrafts((prev) => ({
                          ...prev,
                          [item.book_id]: e.target.value,
                        }))}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="branch-btn-primary"
                        disabled={savingBookId === item.book_id}
                        onClick={() => handleSaveStock(item.book_id)}
                      >
                        {savingBookId === item.book_id ? 'Đang lưu...' : 'Cập nhật'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
