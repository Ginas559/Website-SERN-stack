import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CheckoutPage from '../components/CheckoutPage'
import orderService from '../services/orderService'
import branchService from '../services/branchService'
import discountService from '../services/discountService'
import shippingService from '../services/shippingService'

vi.mock('../services/orderService', () => ({
  default: { createOrder: vi.fn(), getShippingRule: vi.fn().mockResolvedValue({ freeThreshold: 250000 }) },
}))
vi.mock('../services/branchService', () => ({
  default: { getPublicBranches: vi.fn().mockResolvedValue({ data: [] }) },
}))
vi.mock('../services/discountService', () => ({
  default: {
    getActiveDiscounts: vi.fn(),
    validatePromotion: vi.fn(),
  },
}))
vi.mock('../services/userService', () => ({
  default: { getProfile: vi.fn().mockResolvedValue({}), updateProfile: vi.fn() },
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
  it('leaves the recipient name blank even when a profile or saved address has a name', async () => {
    const user = userEvent.setup()
    localStorage.setItem('savedShippingLocation', JSON.stringify({
      fullName: 'Test Shipper',
      address: '1 Vo Van Ngan, Thu Duc',
      streetAddress: '1 Vo Van Ngan',
      provinceId: 202,
      districtId: 1451,
      wardCode: '20901',
    }))
    discountService.getActiveDiscounts.mockResolvedValue({ discounts: [] })
    branchService.getPublicBranches.mockResolvedValue({
      data: [{ id: 17, name: 'Chi nhánh thử', code: 'CN17', address: '17 Nguyễn Huệ', is_active: 1, isDelete: 0 }]
    })
    shippingService.getProvinces.mockResolvedValue({ data: [{ provinceId: 202, provinceName: 'TP. Hồ Chí Minh' }] })
    shippingService.calculateFee.mockResolvedValue({
      data: { shippingFee: 20000, deliveryType: 'INTERNAL', deliveryProvider: 'Shop Shipper (Nội thành TP.HCM)' },
    })

    render(<CheckoutPage
      checkoutItems={[{ id: 1, title: 'Book', price: 100000, discount: 0, quantity: 1 }]}
      currentUser={{ fullName: 'Test Shipper' }}
    />)

    const recipientInput = screen.getByPlaceholderText('Nhập tên người nhận')
    expect(recipientInput).toHaveValue('')
    expect(recipientInput).toBeRequired()

    await user.selectOptions(await screen.findByLabelText('Chi nhánh *'), '17')
    const submitButton = screen.getByRole('button', { name: 'Xác nhận đặt hàng' })
    await waitFor(() => expect(submitButton).toBeEnabled())
    await user.click(submitButton)
    expect(orderService.createOrder).not.toHaveBeenCalled()
  })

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
    branchService.getPublicBranches.mockResolvedValue({
      data: [{ id: 17, name: 'Chi nhánh thử', code: 'CN17', address: '17 Nguyễn Huệ', is_active: 1, isDelete: 0 }]
    })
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

    await user.selectOptions(await screen.findByLabelText('Chi nhánh *'), '17')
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

  it('shows a branch loading error when the public branch request fails', async () => {
    branchService.getPublicBranches.mockRejectedValueOnce(new Error('network error'))
    discountService.getActiveDiscounts.mockResolvedValue({ discounts: [] })
    shippingService.getProvinces.mockResolvedValue({ data: [] })

    render(<CheckoutPage checkoutItems={[{ id: 1, title: 'Book', price: 100000, discount: 0, quantity: 1 }]} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể tải danh sách chi nhánh. Vui lòng thử tải lại trang.')
    expect(screen.getByLabelText('Chi nhánh *')).toBeDisabled()
  })

  it('requires an explicit branch choice and submits the selected branchId', async () => {
    const user = userEvent.setup()
    const branch = { id: 17, name: 'Chi nhánh thử', code: 'CN17', address: '17 Nguyễn Huệ', is_active: 1, isDelete: 0, is_default: 1 }
    localStorage.setItem('accessToken', 'test-token')
    localStorage.setItem('savedShippingLocation', JSON.stringify({
      address: '1 Vo Van Ngan, Thu Duc, Ho Chi Minh',
      streetAddress: '1 Vo Van Ngan',
      provinceId: 202,
      districtId: 1451,
      wardCode: '20901',
    }))
    branchService.getPublicBranches.mockResolvedValue({ data: [branch] })
    discountService.getActiveDiscounts.mockResolvedValue({ discounts: [] })
    shippingService.getProvinces.mockResolvedValue({ data: [{ provinceId: 202, provinceName: 'TP. Hồ Chí Minh' }] })
    shippingService.calculateFee.mockResolvedValue({
      data: { shippingFee: 20000, deliveryType: 'INTERNAL', deliveryProvider: 'Shop Shipper (Nội thành TP.HCM)' },
    })
    orderService.createOrder.mockResolvedValue({ id: 'order-1', total: 120000 })

    render(<CheckoutPage
      checkoutItems={[{ id: 1, title: 'Book', price: 100000, discount: 0, quantity: 1 }]}
      currentUser={{ fullName: 'Nguyen Van A', phoneNumber: '0901234567' }}
    />)

    const branchSelect = await screen.findByLabelText('Chi nhánh *')
    expect(branchSelect).toHaveValue('')
    expect(within(branchSelect).getByRole('option', { name: 'Chi nhánh thử (CN17) — 17 Nguyễn Huệ' })).toBeInTheDocument()
    expect(screen.getByText('Tồn kho của từng sản phẩm được máy chủ xác minh khi đặt hàng; chọn chi nhánh chưa đảm bảo sản phẩm còn hàng.')).toBeInTheDocument()
    expect(screen.getAllByText('Vui lòng chọn chi nhánh để tính phí vận chuyển.').length).toBeGreaterThan(0)
    expect(screen.queryByText('0 đ')).not.toBeInTheDocument()
    expect(shippingService.calculateFee).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeEnabled())

    await user.type(screen.getByPlaceholderText('Nhập tên người nhận'), 'Nguyen Van A')
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hàng' }))
    expect(await screen.findByText('Vui lòng chọn chi nhánh đang hoạt động để xử lý đơn hàng.')).toBeInTheDocument()
    expect(orderService.createOrder).not.toHaveBeenCalled()

    await user.selectOptions(branchSelect, '17')
    await waitFor(() => expect(shippingService.calculateFee).toHaveBeenCalledWith(expect.objectContaining({ branchId: 17 })))
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hàng' }))
    await waitFor(() => expect(orderService.createOrder).toHaveBeenCalledTimes(1))
    expect(orderService.createOrder.mock.calls[0][0].branchId).toBe(17)
    expect(orderService.createOrder.mock.calls[0][0].receiverName).toBe('Nguyen Van A')
  })

  it('ignores a stale shipping response from a previous branch', async () => {
    const user = userEvent.setup()
    const branches = [
      { id: 17, name: 'Chi nhánh A', code: 'CNA', address: '17 Nguyễn Huệ', is_active: 1, isDelete: 0 },
      { id: 18, name: 'Chi nhánh B', code: 'CNB', address: '18 Nguyễn Huệ', is_active: 1, isDelete: 0 },
    ]
    localStorage.setItem('savedShippingLocation', JSON.stringify({
      address: '1 Vo Van Ngan, Thu Duc, Ho Chi Minh',
      streetAddress: '1 Vo Van Ngan',
      provinceId: 202,
      districtId: 1451,
      wardCode: '20901',
    }))
    branchService.getPublicBranches.mockResolvedValue({ data: branches })
    discountService.getActiveDiscounts.mockResolvedValue({ discounts: [] })
    shippingService.getProvinces.mockResolvedValue({ data: [{ provinceId: 202, provinceName: 'TP. Hồ Chí Minh' }] })
    const resolvers = new Map()
    shippingService.calculateFee.mockImplementation(({ branchId }) => new Promise((resolve) => {
      resolvers.set(branchId, resolve)
    }))

    render(<CheckoutPage checkoutItems={[{ id: 1, title: 'Book', price: 100000, discount: 0, quantity: 1 }]} />)
    const branchSelect = await screen.findByLabelText('Chi nhánh *')

    await user.selectOptions(branchSelect, '17')
    await waitFor(() => expect(shippingService.calculateFee).toHaveBeenCalledWith(expect.objectContaining({ branchId: 17 })))
    await user.selectOptions(branchSelect, '18')
    await waitFor(() => expect(shippingService.calculateFee).toHaveBeenCalledWith(expect.objectContaining({ branchId: 18 })))

    resolvers.get(18)({
      data: { shippingFee: 30000, deliveryType: 'INTERNAL', deliveryProvider: 'Shop Shipper (Nội thành TP.HCM)' },
    })
    await waitFor(() => expect(screen.getAllByText('30.000 đ').length).toBeGreaterThan(0))

    resolvers.get(17)({
      data: { shippingFee: 20000, deliveryType: 'INTERNAL', deliveryProvider: 'Shop Shipper (Nội thành TP.HCM)' },
    })
    await waitFor(() => expect(screen.queryByText('20.000 đ')).not.toBeInTheDocument())
    expect(screen.getAllByText('30.000 đ').length).toBeGreaterThan(0)

    await user.selectOptions(branchSelect, '')
    expect(screen.getAllByText('Vui lòng chọn chi nhánh để tính phí vận chuyển.').length).toBeGreaterThan(0)
    expect(screen.queryByText('30.000 đ')).not.toBeInTheDocument()
  })

  it('shows 0 đ for legitimate free shipping with a selected branch', async () => {
    const user = userEvent.setup()
    const branch = { id: 17, name: 'Chi nhánh thử', code: 'CN17', address: '17 Nguyễn Huệ', is_active: 1, isDelete: 0 }
    localStorage.setItem('savedShippingLocation', JSON.stringify({
      address: '1 Vo Van Ngan, Thu Duc, Ho Chi Minh',
      streetAddress: '1 Vo Van Ngan',
      provinceId: 202,
      districtId: 1451,
      wardCode: '20901',
    }))
    branchService.getPublicBranches.mockResolvedValue({ data: [branch] })
    discountService.getActiveDiscounts.mockResolvedValue({ discounts: [] })
    shippingService.getProvinces.mockResolvedValue({ data: [{ provinceId: 202, provinceName: 'TP. Hồ Chí Minh' }] })
    shippingService.calculateFee.mockResolvedValue({
      data: { shippingFee: 0, deliveryType: 'INTERNAL', deliveryProvider: 'Shop Shipper (Nội thành TP.HCM)' },
    })

    render(<CheckoutPage checkoutItems={[{ id: 1, title: 'Book', price: 100000, discount: 0, quantity: 1 }]} />)
    await user.selectOptions(await screen.findByLabelText('Chi nhánh *'), '17')

    expect(await screen.findByText('0 đ')).toBeInTheDocument()
  })
})
