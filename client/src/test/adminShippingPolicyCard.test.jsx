import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import AdminShippingPolicyCard from '../components/AdminShippingPolicyCard'
import storePolicyService from '../services/storePolicyService'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AdminShippingPolicyCard UI Flow', () => {
  it('TC-FE-POL-01: tải chính sách hiện tại và hiển thị đúng ngưỡng freeship', async () => {
    vi.spyOn(storePolicyService, 'getAdminShippingPolicy').mockResolvedValue({
      data: {
        freeThreshold: 250000,
        perKmFee: 5000,
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    })

    render(<AdminShippingPolicyCard onShowToast={vi.fn()} />)

    const thresholdInput = await screen.findByLabelText(/Ngưỡng đơn hàng miễn phí ship/i)
    expect(screen.getByLabelText(/Đơn giá vận chuyển mỗi km/i)).toHaveValue(5000)

    expect(thresholdInput).toHaveValue(250000)
    expect(screen.getByText(/Đơn giá: 5\.000 đ\/km/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Lưu chính sách/i })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Mặc định \(/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/Hiển thị:/i)).not.toBeInTheDocument()
  })

  it('TC-FE-POL-02: hiển thị cảnh báo rủi ro cao khi freeship toàn shop và mở modal xác nhận', async () => {
    vi.spyOn(storePolicyService, 'getAdminShippingPolicy').mockResolvedValue({
      data: {
        freeThreshold: 250000,
        perKmFee: 5000,
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    })
    const updateSpy = vi.spyOn(storePolicyService, 'updateAdminShippingPolicy').mockResolvedValue({
      data: {
        freeThreshold: 0,
        perKmFee: 5000,
        updatedAt: '2026-12-15T11:00:00.000Z',
      },
    })
    const onShowToast = vi.fn()

    render(<AdminShippingPolicyCard onShowToast={onShowToast} />)

    await screen.findByLabelText(/Ngưỡng đơn hàng miễn phí ship/i)
    fireEvent.click(screen.getByRole('button', { name: /Freeship toàn shop/i }))

    expect(screen.getByText(/Cảnh báo rủi ro ảnh hưởng doanh thu cửa hàng/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Lưu chính sách/i }))
    expect(screen.getByText(/Xác nhận thay đổi rủi ro cao/i)).toBeInTheDocument()
    expect(updateSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /Tôi hiểu rủi ro, Xác nhận lưu/i }))

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        freeThreshold: 0,
        perKmFee: 5000,
        expectedUpdatedAt: '2026-12-15T10:00:00.000Z',
      })
    })
    expect(onShowToast).toHaveBeenCalled()
  })

  it('TC-FE-POL-03: lưu trực tiếp thay đổi hợp lệ không có rủi ro và gọi onShowToast', async () => {
    vi.spyOn(storePolicyService, 'getAdminShippingPolicy').mockResolvedValue({
      data: {
        freeThreshold: 250000,
        perKmFee: 5000,
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    })
    const updateSpy = vi.spyOn(storePolicyService, 'updateAdminShippingPolicy')
      .mockResolvedValueOnce({
        data: {
          freeThreshold: 300000,
          perKmFee: 5000,
          updatedAt: '2026-12-15T11:30:00.000Z',
        },
      })
      .mockResolvedValueOnce({
        data: {
          freeThreshold: 350000,
          perKmFee: 5000,
          updatedAt: '2026-12-15T12:00:00.000Z',
        },
      })
    const onShowToast = vi.fn()

    render(<AdminShippingPolicyCard onShowToast={onShowToast} />)

    const thresholdInput = await screen.findByLabelText(/Ngưỡng đơn hàng miễn phí ship/i)

    fireEvent.change(thresholdInput, { target: { value: '300000' } })
    fireEvent.click(screen.getByRole('button', { name: /Lưu chính sách/i }))

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        freeThreshold: 300000,
        perKmFee: 5000,
        expectedUpdatedAt: '2026-12-15T10:00:00.000Z',
      })
    })
    expect(onShowToast).toHaveBeenCalled()

    fireEvent.change(thresholdInput, { target: { value: '350000' } })
    fireEvent.click(screen.getByRole('button', { name: /Lưu chính sách/i }))

    await waitFor(() => {
      expect(updateSpy).toHaveBeenLastCalledWith({
        freeThreshold: 350000,
        perKmFee: 5000,
        expectedUpdatedAt: '2026-12-15T11:30:00.000Z',
      })
    })
  })

  it('TC-FE-POL-04: validates and saves the configured per-kilometer rate', async () => {
    vi.spyOn(storePolicyService, 'getAdminShippingPolicy').mockResolvedValue({
      data: {
        freeThreshold: 250000,
        perKmFee: 5000,
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    })
    const updateSpy = vi.spyOn(storePolicyService, 'updateAdminShippingPolicy')
      .mockResolvedValueOnce({
        data: {
          freeThreshold: 250000,
          perKmFee: 6000,
          updatedAt: '2026-12-15T11:30:00.000Z',
        },
      })
      .mockResolvedValueOnce({
        data: {
          freeThreshold: 250000,
          perKmFee: 7000,
          updatedAt: '2026-12-15T12:00:00.000Z',
        },
      })

    render(<AdminShippingPolicyCard onShowToast={vi.fn()} />)

    const rateInput = await screen.findByLabelText(/Đơn giá vận chuyển mỗi km/i)
    expect(rateInput).toHaveValue(5000)

    fireEvent.change(rateInput, { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: /Lưu chính sách/i }))
    expect(screen.getByText(/phải là số nguyên từ 1 đến 1\.000\.000đ/i)).toBeInTheDocument()
    expect(updateSpy).not.toHaveBeenCalled()

    fireEvent.change(rateInput, { target: { value: '6000.5' } })
    fireEvent.click(screen.getByRole('button', { name: /Lưu chính sách/i }))
    expect(screen.getByText(/phải là số nguyên từ 1 đến 1\.000\.000đ/i)).toBeInTheDocument()
    expect(updateSpy).not.toHaveBeenCalled()

    fireEvent.change(rateInput, { target: { value: '6000' } })
    fireEvent.click(screen.getByRole('button', { name: /Lưu chính sách/i }))
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        freeThreshold: 250000,
        perKmFee: 6000,
        expectedUpdatedAt: '2026-12-15T10:00:00.000Z',
      })
    })
    expect(rateInput).toHaveValue(6000)

    fireEvent.change(rateInput, { target: { value: '7000' } })
    fireEvent.click(screen.getByRole('button', { name: /Lưu chính sách/i }))
    await waitFor(() => {
      expect(updateSpy).toHaveBeenLastCalledWith({
        freeThreshold: 250000,
        perKmFee: 7000,
        expectedUpdatedAt: '2026-12-15T11:30:00.000Z',
      })
    })
  })
})
