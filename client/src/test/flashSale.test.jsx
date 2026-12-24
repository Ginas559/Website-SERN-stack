import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import BookDetail from '../components/BookDetail'
import BookCard from '../components/BookCard'
import AdminFlashSalePanel from '../components/AdminFlashSalePanel'
import ShipperAssignments from '../components/ShipperAssignments'
import shipperService from '../services/shipperService'
import bookService from '../services/bookService'
import flashSaleService from '../services/flashSaleService'

vi.mock('../services/bookService', () => ({ default: { getAdminBooks: vi.fn() } }))
vi.mock('../services/flashSaleService', () => ({ default: {
  getAdminFlashSales: vi.fn(),
  createFlashSale: vi.fn(),
  changeFlashSaleStatus: vi.fn(),
} }))
vi.mock('../services/shipperService', () => ({ default: { getAssignments: vi.fn() } }))
vi.mock('leaflet', () => ({ default: { map: vi.fn(), tileLayer: vi.fn(), marker: vi.fn(), polyline: vi.fn() } }))
vi.mock('../components/BookReviews', () => ({ default: () => null }))
vi.mock('../components/BookShippingInfo', () => ({ default: () => null }))

const makeStore = () => configureStore({ reducer: {
  wishlist: (state = { items: [] }) => state,
  cart: (state = { items: [], total: 0, loading: false }) => state,
} })

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  vi.clearAllMocks()
})

describe('Flash Sale', () => {
  it('shows server-calculated Flash Sale pricing and label', async () => {
    const store = makeStore()
    render(<Provider store={store}><BookCard book={{
      id: 1, title: 'Sale book', author: 'Author', price: 100000, discount: 10,
      effectiveDiscount: 50, effectivePrice: 50000, flashSaleActive: true,
      flash_sale_discount: 50, flash_sale_starts_at: new Date(Date.now() - 60000).toISOString(),
      flash_sale_ends_at: new Date(Date.now() + 600000).toISOString(), quantity: 2,
    }} /></Provider>)
    expect(await screen.findByText('Flash Sale -50%')).toBeInTheDocument()
    expect(await screen.findByText(/50\.000\s*đ/)).toBeInTheDocument()
  })

  it('shows a compact real-time HH:MM:SS sale countdown', async () => {
    const store = makeStore()
    const endsAt = new Date(Date.now() + 90 * 60 * 1000).toISOString()
    render(<Provider store={store}><BookDetail book={{
      id: 3, title: 'Countdown book', author: 'Author', price: 86000, discount: 0, quantity: 2,
      effectiveDiscount: 40, effectivePrice: 51600, flashSaleActive: true,
      flash_sale_discount: 40,
      flash_sale_starts_at: new Date(Date.now() - 60 * 1000).toISOString(),
      flash_sale_ends_at: endsAt,
    }} /></Provider>)
    expect(await screen.findByText('Kết thúc sau')).toBeInTheDocument()
    expect(screen.getByRole('timer')).toHaveTextContent(/01:(29|30):[0-5][0-9]/)
  })

  it('hides the countdown when the Flash Sale reaches its end time', async () => {
    const now = Date.now()
    const store = makeStore()
    const book = {
      id: 4, title: 'Ending Sale book', author: 'Author', price: 86000, discount: 0, quantity: 1,
      effectiveDiscount: 40, effectivePrice: 51600, flashSaleActive: true,
      flash_sale_discount: 40,
      flash_sale_starts_at: new Date(now - 60000).toISOString(),
      flash_sale_ends_at: new Date(now + 2000).toISOString(),
    }
    const { rerender } = render(<Provider store={store}><BookDetail book={book} /></Provider>)
    expect(await screen.findByText('Kết thúc sau')).toBeInTheDocument()
    rerender(<Provider store={store}><BookDetail book={{ ...book, flashSaleActive: false, discount: 0 }} /></Provider>)
    expect(screen.queryByText('Kết thúc sau')).not.toBeInTheDocument()
  })

  it('persists the Flash Sale price when a guest adds from book detail', async () => {
    const store = makeStore()
    const book = {
      id: 41, title: 'Đắc Nhân Tâm', author: 'Dale Carnegie', price: 86000, discount: 0,
      quantity: 5, effectiveDiscount: 22, effectivePrice: 67080, flashSaleActive: true,
      flash_sale_discount: 22,
      flash_sale_starts_at: new Date(Date.now() - 60000).toISOString(),
      flash_sale_ends_at: new Date(Date.now() + 3600000).toISOString(),
    }
    render(<Provider store={store}><BookDetail book={book} /></Provider>)
    await screen.findByText('Flash Sale · giảm 22%')
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vào giỏ hàng' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem('guestCart') || '[]')).toHaveLength(1))
    expect(JSON.parse(localStorage.getItem('guestCart'))[0]).toMatchObject({ unitPrice: 67080, flashSaleActive: true, effectiveDiscount: 22 })
  })

  it('does not enqueue duplicate add-to-cart requests while the first is pending', async () => {
    localStorage.setItem('accessToken', 'test-token')
    let resolveAdd
    const store = makeStore()
    const dispatch = vi.spyOn(store, 'dispatch').mockImplementation(() => new Promise((resolve) => { resolveAdd = resolve }))
    const book = { id: 9, title: 'Test', author: 'Author', price: 10000, discount: 0, quantity: 3 }
    render(<Provider store={store}><BookDetail book={book} /></Provider>)
    const addButton = screen.getByRole('button', { name: 'Thêm vào giỏ hàng' })
    fireEvent.click(addButton)
    fireEvent.click(addButton)
    expect(dispatch).toHaveBeenCalledTimes(1)
    resolveAdd({ type: 'cart/addToCart/fulfilled' })
    await waitFor(() => expect(screen.getByRole('button', { name: /Thêm vào giỏ hàng/ })).toBeEnabled())
  })

  it('searches the book picker and shows clear status for active and hidden campaigns', async () => {
    bookService.getAdminBooks.mockResolvedValue({ books: [
      { id: 1, title: 'Book A', author: 'Author A', price: 10000 },
      { id: 2, title: 'Book B', author: 'Author B', price: 20000 },
    ], totalPages: 1 })
    const now = Date.now()
    flashSaleService.getAdminFlashSales.mockResolvedValue({ flashSales: [
      { id: 1, name: 'Đang chạy', discount_percent: 20, starts_at: new Date(now - 60000).toISOString(), ends_at: new Date(now + 3600000).toISOString(), is_deleted: false, book_count: 1, book_titles: 'Book A' },
      { id: 2, name: 'Đã ẩn', discount_percent: 10, starts_at: '2026-12-10T11:00:00.000Z', ends_at: new Date(now + 3600000).toISOString(), is_deleted: true, book_count: 1, book_titles: 'Book B' },
    ] })
    render(<AdminFlashSalePanel onShowToast={vi.fn()} />)
    await screen.findByText('Đang chạy')
    expect(screen.getByText('Đang diễn ra')).toBeInTheDocument()
    expect(screen.getByText('Đã ẩn', { selector: '.admin-flash-sale-status' })).toBeInTheDocument()
    expect(screen.getByText('18:00 10/12/2026')).toBeInTheDocument()
    expect(screen.getByText('Đã chọn 0')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm sách áp dụng Flash Sale' }), { target: { value: 'Book B' } })
    expect(document.querySelector('.admin-flash-sale-book strong')?.textContent).toBe('Book B')
    expect(document.querySelector('.admin-flash-sale-book-list')?.textContent).not.toContain('Book A')
  })

  it('renders shipper assignment timestamps in Vietnam 24-hour time', async () => {
    shipperService.getAssignments.mockResolvedValue({ data: { assignments: [{
      id: 'assignment-test', orderId: 'order-test', status: 'ASSIGNED', isActive: true,
      assignedAt: '2026-12-10T11:00:00.000Z',
      order: { status: 1, total: 86000, totalQuantity: 1, paymentMethod: 'COD', shippingInfo: { receiverName: 'Test', phone: '0900000000', address: 'Test address' } },
    }], totalPages: 1 } })
    render(<ShipperAssignments />)
    expect(await screen.findByText('Phân công lúc')).toBeInTheDocument()
    expect(screen.getByText('18:00 10 thg 12, 2026')).toBeInTheDocument()
  })

  it('shows the specific overlap conflict returned by the API', async () => {
    bookService.getAdminBooks.mockResolvedValue({ books: [{ id: 1, title: 'Book A', price: 10000 }], totalPages: 1 })
    flashSaleService.getAdminFlashSales.mockResolvedValue({ flashSales: [] })
    const conflict = new Error('Sách đã nằm trong chiến dịch “Sinh nhật” ở khoảng thời gian này.')
    conflict.response = { data: { message: conflict.message, code: 'FLASH_SALE_OVERLAP' } }
    flashSaleService.createFlashSale.mockRejectedValue(conflict)
    render(<AdminFlashSalePanel onShowToast={vi.fn()} />)
    await screen.findByText('Book A')
    const inputs = document.querySelectorAll('.admin-flash-sale-panel form input')
    fireEvent.change(inputs[0], { target: { value: 'Chiến dịch trùng' } })
    fireEvent.change(screen.getByLabelText('Bắt đầu'), { target: { value: '2026-12-20T10:00' } })
    fireEvent.change(screen.getByLabelText('Kết thúc'), { target: { value: '2026-12-22T10:00' } })
    fireEvent.click(screen.getByLabelText(/Book A/))
    fireEvent.click(screen.getByRole('button', { name: 'Tạo Flash Sale' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sách đã nằm trong chiến dịch “Sinh nhật” ở khoảng thời gian này.')
    expect(screen.queryByText('Đã xảy ra lỗi máy chủ.')).not.toBeInTheDocument()
  })

  it('creates a campaign with selected books and UTC timestamps', async () => {
    bookService.getAdminBooks.mockResolvedValue({ books: [{ id: 1, title: 'Book A', price: 10000 }], totalPages: 1 })
    flashSaleService.getAdminFlashSales.mockResolvedValue({ flashSales: [] })
    flashSaleService.createFlashSale.mockResolvedValue({ id: 4 })
    render(<AdminFlashSalePanel onShowToast={vi.fn()} />)
    await screen.findByText(/Book A/)
    const inputs = document.querySelectorAll('.admin-flash-sale-panel form input')
    fireEvent.change(inputs[0], { target: { value: 'Sinh nhật sách' } })
    fireEvent.change(screen.getByLabelText('Bắt đầu'), { target: { value: '2026-12-20T10:00' } })
    fireEvent.change(screen.getByLabelText('Kết thúc'), { target: { value: '2026-12-22T10:00' } })
    fireEvent.click(screen.getByLabelText(/Book A/))
    fireEvent.click(screen.getByRole('button', { name: 'Tạo Flash Sale' }))
    await waitFor(() => expect(flashSaleService.createFlashSale).toHaveBeenCalledTimes(1))
    const payload = flashSaleService.createFlashSale.mock.calls[0][0]
    expect(payload.bookIds).toEqual([1])
    expect(payload.startsAt).toBe(new Date('2026-12-20T10:00').toISOString())
    expect(payload.endsAt).toBe(new Date('2026-12-22T10:00').toISOString())
  })
})
