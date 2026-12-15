import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import CartPage from '../components/CartPage'
import cartReducer from '../store/slices/cartSlice'
import bookService from '../services/bookService'

vi.mock('../services/bookService', () => ({ default: { getById: vi.fn() } }))
vi.mock('../services/orderService', () => ({
  default: { getShippingRule: vi.fn().mockResolvedValue({ standardFee: 25000, freeThreshold: 250000 }) },
}))

const makeStore = () => configureStore({ reducer: { cart: cartReducer } })
const makeBook = (overrides = {}) => ({
  id: 41,
  title: 'Đắc Nhân Tâm',
  author: 'Dale Carnegie',
  price: 86000,
  discount: 0,
  quantity: 10,
  effectivePrice: 51600,
  effectiveDiscount: 40,
  flash_sale_discount: 40,
  flash_sale_starts_at: '2026-12-10T11:00:00.000Z',
  flash_sale_ends_at: '2026-12-10T12:00:00.000Z',
  flashSaleActive: true,
  image: '',
  ...overrides,
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('Guest cart Flash Sale pricing', () => {
  it('refreshes visible line, subtotal and local cart data from the server sale price', async () => {
    localStorage.setItem('guestCart', JSON.stringify([{
      id: 41, bookId: 41, title: 'Đắc Nhân Tâm', author: 'Dale Carnegie',
      price: 86000, discount: 0, quantity: 1, stock: 10,
    }]))
    bookService.getById.mockResolvedValue(makeBook())
    const store = makeStore()
    render(<Provider store={store}><CartPage /></Provider>)

    expect(await screen.findByText('Flash Sale · -40%')).toBeInTheDocument()
    expect(document.querySelector('.cart-price-current')?.textContent).toBe('51.600 đ')
    expect(document.querySelectorAll('.cart-summary-value')[1]?.textContent).toContain('51.600 đ')
    await waitFor(() => {
      const saved = JSON.parse(localStorage.getItem('guestCart'))
      expect(saved[0].unitPrice).toBe(51600)
      expect(saved[0].flashSaleActive).toBe(true)
    })
  })

  it('refreshes guest cart to the regular price when the sale ends while cart remains open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    localStorage.setItem('guestCart', JSON.stringify([{
      id: 41, bookId: 41, title: 'Đắc Nhân Tâm', author: 'Dale Carnegie',
      price: 86000, discount: 0, quantity: 1, stock: 10,
    }]))
    bookService.getById
      .mockResolvedValueOnce(makeBook())
      .mockResolvedValue(makeBook({
        effectivePrice: 86000,
        effectiveDiscount: 0,
        flash_sale_discount: null,
        flashSaleActive: false,
      }))
    const store = makeStore()
    render(<Provider store={store}><CartPage /></Provider>)
    expect(await screen.findByText('Flash Sale · -40%')).toBeInTheDocument()
    await waitFor(() => expect(bookService.getById).toHaveBeenCalledTimes(1))
    const poll = vi.spyOn(window, 'setInterval')
    await vi.advanceTimersByTimeAsync(15000)
    await waitFor(() => expect(bookService.getById).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(document.querySelector('.cart-price-current')?.textContent).toBe('86.000 đ'))
    expect(screen.queryByText('Flash Sale · -40%')).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('guestCart'))[0].unitPrice).toBe(86000)
    poll.mockRestore()
  })
})
