import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import App from '../App'
import bookReducer from '../store/slices/bookSlice'
import categoryReducer from '../store/slices/categorySlice'
import cartReducer from '../store/slices/cartSlice'
import wishlistReducer from '../store/slices/wishlistSlice'
import notificationReducer from '../store/slices/notificationSlice'
import bookService from '../services/bookService'
import categoryService from '../services/categoryService'

vi.mock('../services/notificationSocket', () => ({
  NOTIFICATION_EVENTS: { new: 'notification:new', read: 'notification:read', readAll: 'notification:read-all' },
  acquireNotificationSocket: () => ({ socket: { on: () => {}, off: () => {} }, release: () => {} }),
}))

vi.mock('../services/notificationService', () => ({
  getNotifications: vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0, total: 0, page: 1, limit: 10, totalPages: 0 }),
  getUnreadCount: vi.fn().mockResolvedValue({ unreadCount: 0 }),
  markNotificationRead: vi.fn().mockResolvedValue({}),
  markAllNotificationsRead: vi.fn().mockResolvedValue({}),
}))

const emptyBooksResponse = {
  books: [],
  total: 0,
  page: 1,
  limit: 8,
  totalPages: 1,
}

function makeStore() {
  return configureStore({
    reducer: {
      books: bookReducer,
      categories: categoryReducer,
      cart: cartReducer,
      wishlist: wishlistReducer,
      notifications: notificationReducer,
    },
  })
}

function renderApp(categories = [{ id: 2, name: 'Công nghệ' }]) {
  const store = makeStore()
  vi.spyOn(bookService, 'getAll').mockResolvedValue(emptyBooksResponse)
  vi.spyOn(categoryService, 'getPublicAll').mockResolvedValue(categories)
  render(<Provider store={store}><App /></Provider>)
}

function searchEnvelope(books) {
  return {
    books,
    total: books.length,
    page: 1,
    limit: 5,
    totalPages: 1,
    priceRange: { min: 0, max: 500000 },
  }
}

function makeBook(id, title) {
  return {
    id,
    title,
    author: 'Tác giả kiểm thử',
    price: 100000,
    quantity: 3,
    discount: 0,
    categories: [],
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState({}, document.title, '/')
})

describe('App semantic book search', () => {
  beforeEach(() => {
    window.history.replaceState({}, document.title, '/?tab=books')
  })

  it('submits semantic query and valid category/price filters without keyword-only fields', async () => {
    const user = userEvent.setup()
    vi.spyOn(bookService, 'semanticSearch').mockResolvedValue(searchEnvelope([makeBook(31, 'Sách ngữ nghĩa')]))
    renderApp()

    await waitFor(() => expect(bookService.getAll).toHaveBeenCalled())
    await user.selectOptions(screen.getAllByRole('combobox')[0], '2')
    await user.type(screen.getByPlaceholderText('Giá từ...'), '50000')
    await user.type(screen.getByPlaceholderText('Giá đến...'), '300000')
    await user.click(screen.getByRole('button', { name: 'Semantic Search' }))

    const queryInput = screen.getByRole('searchbox', { name: 'Tìm kiếm sách theo ý nghĩa' })
    await user.type(queryInput, 'sách học lập trình backend')
    expect(bookService.semanticSearch).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')

    await waitFor(() => expect(bookService.semanticSearch).toHaveBeenCalledTimes(1))
    expect(bookService.semanticSearch).toHaveBeenCalledWith(
      {
        query: 'sách học lập trình backend',
        topK: 5,
        categoryId: 2,
        minPrice: 50000,
        maxPrice: 300000,
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )
    expect(await screen.findByText('Sách ngữ nghĩa')).toBeInTheDocument()
    expect(screen.getByText('Tìm thấy: 1 cuốn sách')).toBeInTheDocument()
  })

  it('validates an empty query locally and renders a successful empty response', async () => {
    const user = userEvent.setup()
    const semanticSearch = vi.spyOn(bookService, 'semanticSearch').mockResolvedValue(searchEnvelope([]))
    renderApp()

    await waitFor(() => expect(bookService.getAll).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Semantic Search' }))
    await user.click(screen.getByRole('button', { name: 'Gửi tìm kiếm ngữ nghĩa' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Nhập câu hỏi bạn muốn tìm kiếm.')
    expect(semanticSearch).not.toHaveBeenCalled()

    await user.type(screen.getByRole('searchbox', { name: 'Tìm kiếm sách theo ý nghĩa' }), 'không có kết quả')
    await user.click(screen.getByRole('button', { name: 'Gửi tìm kiếm ngữ nghĩa' }))
    expect(await screen.findByText('Không tìm thấy sách phù hợp')).toBeInTheDocument()
  })

  it.each([
    [429, 'Bạn tìm kiếm quá nhanh. Vui lòng chờ một lát rồi thử lại.'],
    [502, 'Dịch vụ tìm kiếm ngữ nghĩa hiện không khả dụng. Vui lòng thử lại sau.'],
    [503, 'Dịch vụ tìm kiếm ngữ nghĩa hiện không khả dụng. Vui lòng thử lại sau.'],
    [504, 'Yêu cầu tìm kiếm mất quá nhiều thời gian. Vui lòng thử lại.'],
  ])('shows a friendly message for semantic HTTP %s errors', async (status, message) => {
    const user = userEvent.setup()
    vi.spyOn(bookService, 'semanticSearch').mockRejectedValue({
      status,
      message: 'Internal upstream diagnostic',
    })
    renderApp()

    await waitFor(() => expect(bookService.getAll).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Semantic Search' }))
    await user.type(screen.getByRole('searchbox', { name: 'Tìm kiếm sách theo ý nghĩa' }), 'tìm sách')
    await user.click(screen.getByRole('button', { name: 'Gửi tìm kiếm ngữ nghĩa' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByText('Internal upstream diagnostic')).not.toBeInTheDocument()
  })

  it('ignores a stale response after a newer semantic query is submitted', async () => {
    const user = userEvent.setup()
    const pending = []
    vi.spyOn(bookService, 'semanticSearch').mockImplementation((_payload, config) => new Promise((resolve) => {
      pending.push({ resolve, signal: config.signal })
    }))
    renderApp()

    await waitFor(() => expect(bookService.getAll).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Semantic Search' }))
    const queryInput = screen.getByRole('searchbox', { name: 'Tìm kiếm sách theo ý nghĩa' })
    await user.type(queryInput, 'truy vấn cũ')
    await user.click(screen.getByRole('button', { name: 'Gửi tìm kiếm ngữ nghĩa' }))
    await waitFor(() => expect(pending).toHaveLength(1))
    expect(screen.getByText('Đang tìm kiếm theo ý nghĩa...')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gửi tìm kiếm ngữ nghĩa' })).toBeDisabled()

    await user.clear(queryInput)
    await user.type(queryInput, 'truy vấn mới')
    expect(pending[0].signal.aborted).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Gửi tìm kiếm ngữ nghĩa' }))
    await waitFor(() => expect(pending).toHaveLength(2))

    await act(async () => pending[1].resolve(searchEnvelope([makeBook(33, 'Kết quả mới')])))
    await act(async () => pending[0].resolve(searchEnvelope([makeBook(32, 'Kết quả cũ')])))
    expect(await screen.findByText('Kết quả mới')).toBeInTheDocument()
    expect(screen.queryByText('Kết quả cũ')).not.toBeInTheDocument()
  })

  it('aborts and ignores an in-flight semantic response when switching to keyword mode', async () => {
    const user = userEvent.setup()
    let resolveSearch
    let signal
    vi.spyOn(bookService, 'semanticSearch').mockImplementation((_payload, config) => {
      signal = config.signal
      return new Promise((resolve) => { resolveSearch = resolve })
    })
    renderApp()

    await waitFor(() => expect(bookService.getAll).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Semantic Search' }))
    await user.type(screen.getByRole('searchbox', { name: 'Tìm kiếm sách theo ý nghĩa' }), 'đang tìm')
    await user.click(screen.getByRole('button', { name: 'Gửi tìm kiếm ngữ nghĩa' }))
    await waitFor(() => expect(resolveSearch).toBeTypeOf('function'))

    await user.click(screen.getByRole('button', { name: 'Keyword Search' }))
    expect(signal.aborted).toBe(true)
    await act(async () => resolveSearch(searchEnvelope([makeBook(34, 'Không được hiển thị')])))
    expect(screen.queryByText('Không được hiển thị')).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('Tìm theo tiêu đề, tác giả hoặc ISBN...')).toBeInTheDocument()
  })

  it('shows a friendly message for network failures', async () => {
    const user = userEvent.setup()
    vi.spyOn(bookService, 'semanticSearch').mockRejectedValue(new Error('Internal network diagnostic'))
    renderApp()

    await waitFor(() => expect(bookService.getAll).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Semantic Search' }))
    await user.type(screen.getByRole('searchbox', { name: 'Tìm kiếm sách theo ý nghĩa' }), 'tìm sách')
    await user.click(screen.getByRole('button', { name: 'Gửi tìm kiếm ngữ nghĩa' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Không thể kết nối dịch vụ tìm kiếm. Vui lòng kiểm tra kết nối và thử lại.'
    )
    expect(screen.queryByText('Internal network diagnostic')).not.toBeInTheDocument()
  })

  it('retries a failed semantic request without switching to keyword search', async () => {
    const user = userEvent.setup()
    const semanticSearch = vi.spyOn(bookService, 'semanticSearch')
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce(searchEnvelope([makeBook(35, 'Kết quả sau khi thử lại')]))
    renderApp()

    await waitFor(() => expect(bookService.getAll).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Semantic Search' }))
    await user.type(screen.getByRole('searchbox', { name: 'Tìm kiếm sách theo ý nghĩa' }), 'tìm sách')
    await user.click(screen.getByRole('button', { name: 'Gửi tìm kiếm ngữ nghĩa' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Dịch vụ tìm kiếm ngữ nghĩa hiện không khả dụng. Vui lòng thử lại sau.'
    )

    await user.click(screen.getByRole('button', { name: 'Thử tìm lại' }))
    expect(await screen.findByText('Kết quả sau khi thử lại')).toBeInTheDocument()
    expect(semanticSearch).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Semantic Search' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('accepts a result book whose author is null', async () => {
    const user = userEvent.setup()
    const authorlessBook = { ...makeBook(41, 'Sách giấu tên'), author: null }
    vi.spyOn(bookService, 'semanticSearch').mockResolvedValue(searchEnvelope([authorlessBook]))
    renderApp()

    await waitFor(() => expect(bookService.getAll).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Semantic Search' }))
    await user.type(screen.getByRole('searchbox', { name: 'Tìm kiếm sách theo ý nghĩa' }), 'sách không tác giả')
    await user.click(screen.getByRole('button', { name: 'Gửi tìm kiếm ngữ nghĩa' }))

    expect(await screen.findByText('Sách giấu tên')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('handles a malformed semantic response without exposing technical details', async () => {
    const user = userEvent.setup()
    vi.spyOn(bookService, 'semanticSearch').mockResolvedValue({ books: [null], total: 1 })
    renderApp()

    await waitFor(() => expect(bookService.getAll).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Semantic Search' }))
    await user.type(screen.getByRole('searchbox', { name: 'Tìm kiếm sách theo ý nghĩa' }), 'tìm sách')
    await user.click(screen.getByRole('button', { name: 'Gửi tìm kiếm ngữ nghĩa' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Dịch vụ tìm kiếm trả về kết quả không hợp lệ. Vui lòng thử lại.'
    )
  })
})
