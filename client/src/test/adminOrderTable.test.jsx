import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminOrderTable from '../components/AdminOrderTable'
import orderService from '../services/orderService'

vi.mock('../services/orderService', () => ({
  default: {
    getAdminGhnTrackingDetails: vi.fn(async () => ({
      data: {
        status: 'ready_to_pick',
        statusLabel: 'Chờ lấy hàng',
        expectedDeliveryTime: '2026-11-23T16:59:59Z',
        weightGrams: 600,
        lengthCm: 20,
        widthCm: 15,
        heightCm: 10,
        codAmount: 171000,
        shippingFee: 49500,
        items: [{ name: 'Chủ Nghĩa Khắc Kỷ', quantity: 1 }],
      },
    })),
  },
}))
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function renderOrderDetail(order) {
  render(<AdminOrderTable orders={[order]} total={1} page={1} totalPages={1} />)
}

async function openOrderDetail(order) {
  const user = userEvent.setup()
  renderOrderDetail(order)
  await user.click(screen.getByTitle('Bấm để xem chi tiết đơn hàng'))
}

const orderBase = {
  id: '64a9704a-0fad-4d24-bc2a-911094d00a3d',
  user_id: 'e248e092-f975-4722-9683-d5feb0ef65a9',
  total: 304250,
  total_quantity: 1,
  status: 4,
  payment_method: 'COD',
  createdAt: '2026-12-06T18:27:00.000Z',
  customer_name: 'Test User',
  customer_phone: '0000000000',
  customer_email: 'user@gmail.com',
  discount: 1,
  shipping_discount: 3,
  ghn_code: null,
  ghn_fee: 30000,
  ghn_info: {
    subtotal: 332500,
    shippingFee: 30000,
    customerShippingFee: 5000,
    productDiscountAmount: 33250,
    shippingDiscountAmount: 25000,
    discountValue: 58250,
    productCouponCode: 'BOOKWEB10',
    shippingCouponCode: 'FREESHIP',
    couponCode: 'BOOKWEB10',
    deliveryType: 'TEST_ONLY',
  },
  items: [{
    book_id: 94,
    title: 'Refactoring: Cải Thiện Thiết Kế Mã Nguồn Hiện Có',
    author: 'Martin Fowler',
    quantity: 1,
    total: 332500,
  }],
}

describe('Admin order detail voucher breakdown', () => {
  it('shows product and shipping vouchers as separate amounts', async () => {
    await openOrderDetail(orderBase)

    expect(screen.getByText('Voucher tiền hàng (BOOKWEB10):')).toBeInTheDocument()
    expect(screen.getByText('-33.250 đ')).toBeInTheDocument()
    expect(screen.getByText('Voucher phí ship (FREESHIP):')).toBeInTheDocument()
    expect(screen.getByText('-25.000 đ')).toBeInTheDocument()
    expect(screen.queryByText('Voucher giảm giá (BOOKWEB10):')).not.toBeInTheDocument()
  })

  it('loads GHN delivery and parcel details when Admin opens a GHN order', async () => {
    await openOrderDetail({ ...orderBase, ghn_code: 'LYC67C' })

    expect(orderService.getAdminGhnTrackingDetails).toHaveBeenCalledWith(orderBase.id)
    expect(await screen.findByText('Dự kiến giao')).toBeInTheDocument()
    expect(screen.getByText('Chờ lấy hàng')).toBeInTheDocument()
    expect(screen.getByText('GHN thu hộ (COD)')).toBeInTheDocument()
    expect(screen.getByText('600 g')).toBeInTheDocument()
  })

  it('keeps the combined voucher line for older orders without split amounts', async () => {
    const legacyOrder = {
      ...orderBase,
      discount: 50000,
      shipping_discount: null,
      ghn_info: {
        subtotal: 200000,
        shippingFee: 25000,
        productDiscountAmount: null,
        shippingDiscountAmount: null,
        discountValue: 50000,
        couponCode: 'OLD-CODE',
        deliveryType: 'GHN',
      },
    }
    await openOrderDetail(legacyOrder)

    const breakdown = document.querySelector('.admin-order-calc-breakdown')
    expect(within(breakdown).getByText('Voucher giảm giá (OLD-CODE):')).toBeInTheDocument()
    expect(within(breakdown).getByText('-50.000 đ')).toBeInTheDocument()
  })
})
