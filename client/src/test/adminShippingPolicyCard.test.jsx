import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import AdminShippingPolicyCard from '../components/AdminShippingPolicyCard'
import storePolicyService from '../services/storePolicyService'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AdminShippingPolicyCard UI Flow', () => {
  it('TC-FE-POL-01: tải chính sách hiện tại và hiển thị đúng phí chuẩn cùng ngưỡng freeship', async () => {
    vi.spyOn(storePolicyService, 'getAdminShippingPolicy').mockResolvedValue({
      data: {
        standardFee: 25000,
        freeThreshold: 250000,
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    })

    render(<AdminShippingPolicyCard onShowToast={vi.fn()} />)

    const feeInput = await screen.findByLabelText(/Phí giao hàng tiêu chuẩn/i)
    const thresholdInput = screen.getByLabelText(/Ngưỡng đơn hàng miễn phí ship/i)

    expect(feeInput).toHaveValue(25000)
    expect(thresholdInput).toHaveValue(250000)
    expect(screen.getByRole('button', { name: /Lưu chính sách/i })).toBeDisabled()
  })

  it('TC-FE-POL-02: hiển thị cảnh báo rủi ro cao khi đặt phí 0đ và mở modal xác nhận trước khi lưu', async () => {
    vi.spyOn(storePolicyService, 'getAdminShippingPolicy').mockResolvedValue({
      data: {
        standardFee: 25000,
        freeThreshold: 250000,
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    })
    const updateSpy = vi.spyOn(storePolicyService, 'updateAdminShippingPolicy').mockResolvedValue({
      data: {
        standardFee: 0,
        freeThreshold: 0,
        updatedAt: '2026-12-15T11:00:00.000Z',
      },
    })
    const onShowToast = vi.fn()

    render(<AdminShippingPolicyCard onShowToast={onShowToast} />)

    await screen.findByLabelText(/Phí giao hàng tiêu chuẩn/i)
    fireEvent.click(screen.getByRole('button', { name: /Freeship toàn shop/i }))

    expect(screen.getByText(/Cảnh báo rủi ro ảnh hưởng doanh thu cửa hàng/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Lưu chính sách/i }))
    expect(screen.getByText(/Xác nhận thay đổi rủi ro cao/i)).toBeInTheDocument()
    expect(updateSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /Tôi hiểu rủi ro, Xác nhận lưu/i }))

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        standardFee: 0,
        freeThreshold: 0,
        expectedUpdatedAt: '2026-12-15T10:00:00.000Z',
      })
    })
    expect(onShowToast).toHaveBeenCalled()
  })

  it('TC-FE-POL-03: lưu trực tiếp thay đổi hợp lệ không có rủi ro và gọi onShowToast', async () => {
    vi.spyOn(storePolicyService, 'getAdminShippingPolicy').mockResolvedValue({
      data: {
        standardFee: 25000,
        freeThreshold: 250000,
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    })
    const updateSpy = vi.spyOn(storePolicyService, 'updateAdminShippingPolicy').mockResolvedValue({
      data: {
        standardFee: 30000,
        freeThreshold: 300000,
        updatedAt: '2026-12-15T11:30:00.000Z',
      },
    })
    const onShowToast = vi.fn()

    render(<AdminShippingPolicyCard onShowToast={onShowToast} />)

    const feeInput = await screen.findByLabelText(/Phí giao hàng tiêu chuẩn/i)
    const thresholdInput = screen.getByLabelText(/Ngưỡng đơn hàng miễn phí ship/i)

    fireEvent.change(feeInput, { target: { value: '30000' } })
    fireEvent.change(thresholdInput, { target: { value: '300000' } })
    fireEvent.click(screen.getByRole('button', { name: /Lưu chính sách/i }))

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        standardFee: 30000,
        freeThreshold: 300000,
        expectedUpdatedAt: '2026-12-15T10:00:00.000Z',
      })
    })
    expect(onShowToast).toHaveBeenCalled()
  })
})
