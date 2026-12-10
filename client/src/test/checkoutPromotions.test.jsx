import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CheckoutPage from '../components/CheckoutPage'
import discountService from '../services/discountService'
import shippingService from '../services/shippingService'

vi.mock('../services/orderService', () => ({
  default: { createOrder: vi.fn(), getShippingRule: vi.fn().mockResolvedValue({ standardFee: 25000, freeThreshold: 250000 }) },
}))
vi.mock('../services/discountService', () => ({
  default: {
    getActiveDiscounts: vi.fn(),
    validatePromotion: vi.fn(),
  },
}))
vi.mock('../services/userService', () => ({
  default: { getProfile: vi.fn(), updateProfile: vi.fn() },
}))
vi.mock('../services/shippingService', () => ({
  default: {
    getProvinces: vi.fn(),
    getDistricts: vi.fn(),
    getWards: vi.fn(),
    calculateFee: vi.fn(),
  },
}))

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
})

describe('Checkout shipping promotions', () => {
  it('shows the Flash Sale label, reduced unit price and crossed-out base price', async () => {
    discountService.getActiveDiscounts.mockResolvedValue({ discounts: [] })
    shippingService.getProvinces.mockResolvedValue({ data: [] })
    render(<CheckoutPage checkoutItems={[{
      id: 41,
      title: 'Đắc Nhân Tâm',
      price: 86000,
      discount: 0,
      effectiveDiscount: 22,
      flashSaleDiscount: 22,
      flashSaleActive: true,
      unitPrice: 67080,
      quantity: 1,
    }]} />)

    expect(await screen.findByText('Flash Sale −22%')).toBeInTheDocument()
    expect(screen.getByText('67.080 đ × 1')).toBeInTheDocument()
    expect(screen.getByText('Giá gốc 86.000 đ')).toBeInTheDocument()
    expect(document.querySelector('.checkout-item-price')?.textContent).toBe('67.080 đ')
    expect(document.querySelector('.checkout-calc-val')?.textContent).toBe('67.080 đ')
  })

  it('applies one product voucher and one shipping voucher using the current quote', async () => {
    const user = userEvent.setup()
    localStorage.setItem('savedShippingLocation', JSON.stringify({
      address: '1 Vo Van Ngan, Thu Duc, Ho Chi Minh',
      streetAddress: '1 Vo Van Ngan',
      provinceId: 202,
      districtId: 1451,
      wardCode: '20901',
    }))
    discountService.getActiveDiscounts.mockResolvedValue({ discounts: [] })
    shippingService.getProvinces.mockResolvedValue({ data: [{ provinceId: 202, provinceName: 'TP. Hồ Chí Minh' }] })
    shippingService.calculateFee.mockResolvedValue({
      data: { shippingFee: 20000, deliveryType: 'INTERNAL', deliveryProvider: 'Shop Shipper (Nội thành TP.HCM)' },
    })
    discountService.validatePromotion.mockImplementation(async ({ code, shippingFee }) => {
      if (code === 'BOOK10') {
        return { promotion_scope: 'ORDER', discount: { code, discount_type: 'FIXED', value: 10000 }, discountAmount: 10000 }
      }
      if (code === 'SHIP15') {
        return { promotion_scope: 'SHIPPING', discount: { code, discount_type: 'FIXED', value: 15000 }, discountAmount: Math.min(15000, shippingFee) }
      }
      throw new Error('Mã không hợp lệ')
    })

    render(<CheckoutPage checkoutItems={[{ id: 1, title: 'Book', price: 100000, discount: 0, quantity: 1 }]} />)

    await screen.findByText('Shop Shipper (Nội thành TP.HCM)')
    await user.type(screen.getByPlaceholderText('Nhập mã giảm tiền hàng'), 'BOOK10')
    await user.click(screen.getAllByRole('button', { name: 'Áp dụng' })[0])
    await waitFor(() => expect(screen.getByText('Voucher tiền hàng (BOOK10):')).toBeInTheDocument())

    const shippingInput = screen.getByPlaceholderText('Chọn địa chỉ để áp dụng voucher ship')
    await user.type(shippingInput, 'SHIP15')
    const shippingApplyButton = screen.getByRole('button', { name: 'Áp dụng' })
    await waitFor(() => expect(shippingApplyButton).toBeEnabled())
    await user.click(shippingApplyButton)

    await waitFor(() => expect(screen.getByText('Voucher phí ship (SHIP15):')).toBeInTheDocument())
    expect(discountService.validatePromotion).toHaveBeenCalledWith({ code: 'SHIP15', subtotal: 100000, shippingFee: 20000 })
    expect(within(document.querySelector('.checkout-total-val')).getByText('95.000 đ')).toBeInTheDocument()
  })

  it('blocks applying a shipping voucher until a verified shipping quote exists', async () => {
    const user = userEvent.setup()
    discountService.getActiveDiscounts.mockResolvedValue({ discounts: [] })
    shippingService.getProvinces.mockResolvedValue({ data: [] })

    render(<CheckoutPage checkoutItems={[{ id: 1, title: 'Book', price: 100000, discount: 0, quantity: 1 }]} />)
    await user.type(screen.getByPlaceholderText('Chọn địa chỉ để áp dụng voucher ship'), 'SHIP15')
    expect(screen.getAllByRole('button', { name: 'Áp dụng' })[1]).toBeDisabled()
    expect(discountService.validatePromotion).not.toHaveBeenCalled()
  })
})
