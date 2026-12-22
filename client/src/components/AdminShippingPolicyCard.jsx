import { useState, useEffect, useCallback } from 'react'
import storePolicyService from '../services/storePolicyService'
import { DEFAULT_SHIPPING_RULE, invalidateShippingRuleCache } from '../utils/pricing'
import { MaterialCommunityIcon } from './common/Icons'

function formatVnd(amount) {
  return Number(amount || 0).toLocaleString('vi-VN') + ' đ'
}

function evaluatePolicyRisks(threshold) {
  if (
    !Number.isInteger(threshold) ||
    threshold < 0 ||
    threshold > 1000000000
  ) {
    return { severity: 'none', risks: [] }
  }

  const risks = []
  let severity = 'none'
  const markSeverity = (level) => {
    if (level === 'danger') {
      severity = 'danger'
    } else if (level === 'warning' && severity === 'none') {
      severity = 'warning'
    }
  }

  if (threshold === 0) {
    markSeverity('danger')
    risks.push('Đang áp dụng Freeship 0 đ cho toàn bộ đơn hàng mới — cửa hàng sẽ tự chịu 100% chi phí vận chuyển.')
  }

  if (threshold > 0 && threshold < 100000) {
    markSeverity('danger')
    risks.push(`Ngưỡng miễn phí ship (${formatVnd(threshold)}) quá rẻ (dưới 100.000 đ) — đơn sách nhỏ cũng được freeship, có nguy cơ hụt lợi nhuận.`)
  } else if (threshold > 2000000) {
    markSeverity('warning')
    risks.push(`Ngưỡng miễn phí ship (${formatVnd(threshold)}) quá cao (trên 2.000.000 đ) — khách hàng rất khó đạt freeship, có thể giảm tỷ lệ chốt đơn.`)
  } else if (threshold >= 100000 && threshold < 150000) {
    markSeverity('warning')
    risks.push(`Ngưỡng miễn phí ship (${formatVnd(threshold)}) thấp hơn đáng kể so với mức mặc định (250.000 đ).`)
  }

  return { severity, risks }
}

function AdminShippingPolicyCard({ onShowToast }) {
  const [freeThreshold, setFreeThreshold] = useState(String(DEFAULT_SHIPPING_RULE.freeThreshold))
  const [perKmFee, setPerKmFee] = useState('')
  const [savedSnapshot, setSavedSnapshot] = useState({
    freeThreshold: DEFAULT_SHIPPING_RULE.freeThreshold,
    perKmFee: null,
    updatedAt: null,
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [pendingConfirm, setPendingConfirm] = useState(null)

  const applyPolicyState = useCallback((policy) => {
    const nextThreshold = Number(policy?.freeThreshold ?? DEFAULT_SHIPPING_RULE.freeThreshold)
    const nextPerKmFee = Number(policy?.perKmFee)
    if (!Number.isSafeInteger(nextPerKmFee) || nextPerKmFee < 1 || nextPerKmFee > 1000000) {
      throw new Error('Không thể tải đơn giá vận chuyển mỗi km hợp lệ.')
    }
    const nextUpdatedAt = policy?.updatedAt || null
    setFreeThreshold(String(nextThreshold))
    setPerKmFee(String(nextPerKmFee))
    setPendingConfirm(null)
    setSavedSnapshot({
      freeThreshold: nextThreshold,
      perKmFee: nextPerKmFee,
      updatedAt: nextUpdatedAt,
    })
  }, [])

  const fetchLatestPolicy = useCallback(() => {
    setLoading(true)
    setFormError('')
    return storePolicyService
      .getAdminShippingPolicy()
      .then((res) => {
        const policy = res?.data || res
        applyPolicyState(policy)
        invalidateShippingRuleCache(policy)
      })
      .catch((err) => {
        setFormError(err.message || 'Không thể tải chính sách vận chuyển hiện hành.')
      })
      .finally(() => {
        setLoading(false)
      })
  }, [applyPolicyState])

  useEffect(() => {
    let active = true
    storePolicyService
      .getAdminShippingPolicy()
      .then((res) => {
        if (!active) return
        const policy = res?.data || res
        applyPolicyState(policy)
        invalidateShippingRuleCache(policy)
      })
      .catch((err) => {
        if (!active) return
        setFormError(err.message || 'Không thể tải chính sách vận chuyển hiện hành.')
      })
      .finally(() => {
        if (active) {
          setLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [applyPolicyState])

  const parsedThreshold = freeThreshold === '' ? NaN : Number(freeThreshold)
  const parsedPerKmFee = perKmFee === '' ? NaN : Number(perKmFee)
  const isDirty = parsedThreshold !== savedSnapshot.freeThreshold
    || perKmFee !== String(savedSnapshot.perKmFee)
  const isFreeshipInForm = parsedThreshold === 0
  const liveRisk = evaluatePolicyRisks(parsedThreshold)

  const handleResetToSaved = () => {
    setFormError('')
    setPendingConfirm(null)
    setFreeThreshold(String(savedSnapshot.freeThreshold))
    setPerKmFee(String(savedSnapshot.perKmFee))
  }

  const handleApplyFreeShipPreset = () => {
    setFormError('')
    setPendingConfirm(null)
    setFreeThreshold('0')
  }

  const commitPolicyUpdate = async (targetThreshold = parsedThreshold, targetPerKmFee = parsedPerKmFee) => {
    setSaving(true)
    try {
      const res = await storePolicyService.updateAdminShippingPolicy({
        freeThreshold: targetThreshold,
        perKmFee: targetPerKmFee,
        expectedUpdatedAt: savedSnapshot.updatedAt,
      })
      const updated = res?.data || res
      applyPolicyState(updated)
      invalidateShippingRuleCache(updated)
      if (onShowToast) {
        onShowToast(res?.message || 'Cập nhật chính sách vận chuyển toàn shop thành công.', 'success')
      }
    } catch (err) {
      setPendingConfirm(null)
      const status = err?.status || err?.response?.status
      const message = err?.message || err?.response?.data?.message || 'Không thể cập nhật chính sách vận chuyển.'
      setFormError(message)
      if (onShowToast) {
        onShowToast(message, 'error')
      }
      if (status === 409) {
        fetchLatestPolicy()
      }
    } finally {
      setSaving(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setFormError('')
    setPendingConfirm(null)

    if (!Number.isInteger(parsedThreshold) || parsedThreshold < 0 || parsedThreshold > 1000000000) {
      setFormError('Ngưỡng miễn phí vận chuyển phải là số nguyên từ 0 đến 1.000.000.000đ.')
      return
    }
    if (!Number.isInteger(parsedPerKmFee) || parsedPerKmFee < 1 || parsedPerKmFee > 1000000) {
      setFormError('Đơn giá vận chuyển mỗi km phải là số nguyên từ 1 đến 1.000.000đ.')
      return
    }

    const evaluation = evaluatePolicyRisks(parsedThreshold)
    if (evaluation.risks.length > 0) {
      setPendingConfirm({
        freeThreshold: parsedThreshold,
        severity: evaluation.severity,
        risks: evaluation.risks,
      })
      return
    }

    await commitPolicyUpdate(parsedThreshold)
  }

  const isGlobalFreeShip = savedSnapshot.freeThreshold === 0
  return (
    <section className="admin-policy-card">
      <div className="admin-policy-header">
        <div>
          <h3 className="admin-policy-title"><MaterialCommunityIcon name="truck-delivery" size={18} /> Chính sách vận chuyển &amp; Freeship toàn shop</h3>
          <p className="admin-policy-subtitle">
            {loading
              ? 'Đang tải cấu hình từ SQL Server...'
              : `${isGlobalFreeShip
                ? 'Đang áp dụng: Miễn phí vận chuyển cho toàn bộ đơn hàng'
                : `Đang áp dụng: Miễn phí ship cho đơn từ ${formatVnd(savedSnapshot.freeThreshold)}`}${savedSnapshot.perKmFee !== null ? ` • Đơn giá: ${formatVnd(savedSnapshot.perKmFee)}/km` : ''}`}
          </p>
        </div>
        <div className="admin-policy-presets">
          <button
            type="button"
            className="admin-policy-preset-btn"
            disabled={loading || saving || !savedSnapshot.updatedAt || isFreeshipInForm}
            onClick={handleApplyFreeShipPreset}
          >
             <><MaterialCommunityIcon name="lightning-bolt" size={15} /> Freeship toàn shop (0đ)</>
          </button>
        </div>
      </div>

      <form className="admin-policy-form" noValidate onSubmit={handleSubmit}>
        <div className="admin-policy-fields">
          <label className="admin-policy-field">
            <span>Ngưỡng đơn hàng miễn phí ship (VNĐ)</span>
            <input
              type="number"
              min="0"
              max="1000000000"
              step="10000"
              value={freeThreshold}
              disabled={loading || saving || !savedSnapshot.updatedAt}
              onChange={(e) => {
                setFormError('')
                setPendingConfirm(null)
                setFreeThreshold(e.target.value)
              }}
            />
          </label>
          <label className="admin-policy-field">
            <span>Đơn giá vận chuyển mỗi km (VNĐ)</span>
            <input
              type="number"
              min="1"
              max="1000000"
              step="1"
              value={perKmFee}
              disabled={loading || saving || !savedSnapshot.updatedAt}
              onChange={(e) => {
                setFormError('')
                setPendingConfirm(null)
                setPerKmFee(e.target.value)
              }}
            />
          </label>
        </div>

        <div className="admin-policy-actions">
          {isDirty && (
            <button
              type="button"
              className="admin-btn-reset-filters"
              disabled={saving}
              onClick={handleResetToSaved}
            >
              Hoàn tác
            </button>
          )}
          <button
            type="submit"
            className="admin-policy-save-btn"
            disabled={loading || saving || !savedSnapshot.updatedAt || !isDirty}
          >
            {saving ? 'Đang lưu...' : 'Lưu chính sách'}
          </button>
        </div>
      </form>

      {isDirty && liveRisk.risks.length > 0 && (
        <div className={`admin-policy-alert ${liveRisk.severity}`}>
          <strong>
            {liveRisk.severity === 'danger'
               ? <><MaterialCommunityIcon name="alert-circle-outline" size={16} /> Cảnh báo rủi ro ảnh hưởng doanh thu cửa hàng:</>
               : <><MaterialCommunityIcon name="alert-circle-outline" size={16} /> Lưu ý mức phí/ngưỡng khác thường:</>}
          </strong>
          <ul>
            {liveRisk.risks.map((risk) => (
              <li key={risk}>{risk}</li>
            ))}
          </ul>
        </div>
      )}

      {formError && <p className="admin-policy-error">{formError}</p>}

      {pendingConfirm && (
        <div
          className="admin-modal-overlay"
          onClick={() => {
            if (!saving) {
              setPendingConfirm(null)
            }
          }}
        >
          <div
            className="admin-modal-box block-confirm"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-header">
              <h2
                className="admin-modal-title"
                style={{ color: pendingConfirm.severity === 'danger' ? '#f87171' : '#f3c57e' }}
              >
                {pendingConfirm.severity === 'danger'
                   ? <><MaterialCommunityIcon name="alert-circle-outline" size={18} /> Xác nhận thay đổi rủi ro cao</>
                   : <><MaterialCommunityIcon name="alert-circle-outline" size={18} /> Xác nhận cập nhật chính sách</>}
              </h2>
              <button
                type="button"
                className="admin-modal-close"
                disabled={saving}
                onClick={() => setPendingConfirm(null)}
              >
                &times;
              </button>
            </div>

            <div className="admin-modal-form">
              <div className="admin-policy-modal-compare">
                <div className="admin-policy-compare-box">
                  <span className="admin-policy-compare-label">Đang áp dụng</span>
                  <span>Freeship từ: <strong>{formatVnd(savedSnapshot.freeThreshold)}</strong></span>
                </div>
                <div className="admin-policy-compare-box next">
                  <span className="admin-policy-compare-label">Sắp thay đổi thành</span>
                  <span>Freeship từ: <strong>{formatVnd(pendingConfirm.freeThreshold)}</strong></span>
                </div>
              </div>

              <div className={`admin-policy-alert ${pendingConfirm.severity}`} style={{ marginTop: 0 }}>
                <strong>Các điểm cần kiểm tra kỹ trước khi áp dụng:</strong>
                <ul>
                  {pendingConfirm.risks.map((risk) => (
                    <li key={risk}>{risk}</li>
                  ))}
                </ul>
              </div>

              <p className="admin-policy-modal-note">
                Thay đổi chỉ áp dụng cho giỏ hàng và các đơn hàng tạo mới sau thời điểm lưu; toàn bộ đơn đã đặt trước đó vẫn giữ nguyên số tiền ban đầu.
              </p>

              <div className="admin-modal-actions">
                <button
                  type="button"
                  className="admin-btn-reset-filters"
                  disabled={saving}
                  onClick={() => setPendingConfirm(null)}
                >
                  Hủy, để sửa lại
                </button>
                <button
                  type="button"
                  className={pendingConfirm.severity === 'danger' ? 'admin-btn-danger' : 'admin-policy-save-btn'}
                  disabled={saving}
                  onClick={() => commitPolicyUpdate(pendingConfirm.freeThreshold, parsedPerKmFee)}
                >
                  {saving ? 'Đang lưu...' : 'Tôi hiểu rủi ro, Xác nhận lưu'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

export default AdminShippingPolicyCard
