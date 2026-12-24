import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import cartReducer from '../store/slices/cartSlice'
import bookReducer from '../store/slices/bookSlice'
import OrderHistoryPage from '../components/OrderHistoryPage'
import orderService from '../services/orderService'
import * as reviewServiceModule from '../services/reviewService'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function createTestStore() {
  return configureStore({
    reducer: {
      cart: cartReducer,
      books: bookReducer,
    },
  })
}

describe('OrderHistoryPage Flash Sale & VNPAY Display', () => {
  it('shows delivery proof when the customer order includes one', async () => {
    vi.spyOn(orderService, 'getUserOrders').mockResolvedValue({
      data: {
        orders: [{
          id: 'ORD-POD-CUSTOMER',
          status: 3,
          total: 100000,
          total_quantity: 1,
          createdAt: '2026-12-15T10:00:00.000Z',
          delivery_proof_image: 'https://cdn.example/proof.jpg',
          ghn_info: JSON.stringify({ receiverName: 'Khách POD', phone: '0901234567', address: '1 Võ Văn Ngân' }),
          items: [],
        }],
        totalPages: 1,
        total: 1,
      },
    })
    vi.spyOn(reviewServiceModule, 'getMyReviewedBookIds').mockResolvedValue([])

    render(
      <Provider store={createTestStore()}>
        <OrderHistoryPage onNavigateToBooks={vi.fn()} onNavigateToCart={vi.fn()} />
      </Provider>
    )

    expect(await screen.findByRole('img', { name: 'Ảnh minh chứng giao hàng' })).toHaveAttribute('src', 'https://cdn.example/proof.jpg')
  })

  it('does not show delivery proof when the customer order has none', async () => {
    vi.spyOn(orderService, 'getUserOrders').mockResolvedValue({
      data: { orders: [{ id: 'ORD-NO-POD', status: 2, total: 100000, total_quantity: 1, createdAt: '2026-12-15T10:00:00.000Z', delivery_proof_image: null, ghn_info: '{}', items: [] }], totalPages: 1, total: 1 },
    })
    vi.spyOn(reviewServiceModule, 'getMyReviewedBookIds').mockResolvedValue([])

    render(
      <Provider store={createTestStore()}>
        <OrderHistoryPage onNavigateToBooks={vi.fn()} onNavigateToCart={vi.fn()} />
      </Provider>
    )

    await screen.findByText(/Mã đơn:/i)
    expect(screen.queryByRole('img', { name: 'Ảnh minh chứng giao hàng' })).not.toBeInTheDocument()
  })

  it('TC-FE-ORDHIST-01: hiển thị đơn VNPAY đã thanh toán cùng snapshot Flash Sale và tách 2 voucher', async () => {
    vi.spyOn(orderService, 'getUserOrders').mockResolvedValue({
      data: {
        orders: [
          {
          id: 'ORD-FS-2026',
          status: 1,
          payment_method: 'VNPAY',
          total: 185000,
          total_quantity: 2,
          createdAt: '2026-12-15T10:00:00.000Z',
          receiver_name: 'Nguyễn Khách Hàng',
          phone: '0901234567',
          address: '1 Võ Văn Ngân, Thủ Đức, TP.HCM',
          ghn_info: JSON.stringify({
            shippingFee: 25000,
            productCouponCode: 'BOOK15',
            productDiscountAmount: 15000,
            shippingCouponCode: 'SHIP25',
            shippingDiscountAmount: 25000,
            deliveryType: 'INTERNAL',
          }),
          items: [
            {
              id: 1,
              book_id: 10,
              title: 'Design Patterns',
              quantity: 2,
              unit_price: 100000,
              original_unit_price: 200000,
              applied_discount: 50,
              applied_promotion_type: 'FLASH_SALE',
              stock_quantity: 5,
            },
          ],
        },
        ],
        totalPages: 1,
        total: 1,
      },
    })
    vi.spyOn(reviewServiceModule, 'getMyReviewedBookIds').mockResolvedValue([])

    render(
      <Provider store={createTestStore()}>
        <OrderHistoryPage onNavigateToBooks={vi.fn()} onNavigateToCart={vi.fn()} />
      </Provider>
    )

    expect(await screen.findByText(/Design Patterns/i)).toBeInTheDocument()
    expect(screen.getByText(/Đã thanh toán \(Liên hệ CSKH\)/i)).toBeInTheDocument()
    expect(screen.getByText(/Voucher tiền hàng \(BOOK15\)/i)).toBeInTheDocument()
    expect(screen.getByText(/Voucher phí ship \(SHIP25\)/i)).toBeInTheDocument()
    expect(screen.getByText(/185\.000 đ/i)).toBeInTheDocument()
  })
})
