import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { configureStore } from '@reduxjs/toolkit'
import { Provider } from 'react-redux'
import App from '../App'
import bookReducer from '../store/slices/bookSlice'
import categoryReducer from '../store/slices/categorySlice'
import cartReducer from '../store/slices/cartSlice'
import wishlistReducer from '../store/slices/wishlistSlice'
import bookService from '../services/bookService'
import cartService from '../services/cartService'
import wishlistService from '../services/wishlistService'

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

const book = {
  id: 517,
  title: 'Buy Now Test Book',
  author: 'Test Author',
  price: 120000,
  discount: 0,
  quantity: 5,
  image: '',
  description: '',
  categories: [],
  relatedBooks: [],
}

function createStore() {
  return configureStore({
    reducer: {
      books: bookReducer,
      categories: categoryReducer,
      cart: cartReducer,
      wishlist: wishlistReducer,
    },
  })
}

function mockBookDetailServices({ authenticated = false, addItemResult, addItemError } = {}) {
  const addItem = vi.spyOn(cartService, 'addItem')
  if (addItemError) addItem.mockRejectedValue(addItemError)
  else addItem.mockResolvedValue(addItemResult)

  vi.spyOn(bookService, 'getById').mockResolvedValue(book)
  if (authenticated) {
    vi.spyOn(cartService, 'getCart').mockResolvedValue({ items: [], total: 0, totalQuantity: 0 })
    vi.spyOn(wishlistService, 'getWishlist').mockResolvedValue({ items: [], totalItems: 0 })
  }

  const testStore = createStore()
  render(
    <Provider store={testStore}>
      <App />
    </Provider>
  )
  return { addItem, testStore }
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  window.history.replaceState({}, document.title, `/?tab=books&bookId=${book.id}`)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState({}, document.title, '/')
})

describe('Buy Now flow', () => {
  it('persists the book to guestCart for a guest and opens the cart', async () => {
    const { addItem } = mockBookDetailServices()
    const user = userEvent.setup()

    await screen.findByText(book.title)
    await user.click(screen.getByRole('button', { name: 'Mua ngay' }))

    await screen.findByRole('heading', { name: /Giỏ hàng mua sắm/ })
    expect(addItem).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem('guestCart'))).toEqual([
      expect.objectContaining({ bookId: book.id, title: book.title, quantity: 1 }),
    ])
  })

  it('adds the selected book to the authenticated cart API before opening the cart', async () => {
    localStorage.setItem('accessToken', 'test-access-token')
    sessionStorage.setItem('accessToken', 'test-access-token')
    localStorage.setItem('user', JSON.stringify({ id: 'customer-1', role: 'Customer', fullName: 'Test Customer' }))

    const cartWithBook = {
      items: [{
        id: book.id,
        bookId: book.id,
        title: book.title,
        author: book.author,
        price: book.price,
        discount: book.discount,
        quantity: 1,
        stock: book.quantity,
        total: book.price,
      }],
      total: book.price,
      totalQuantity: 1,
    }
    const { addItem } = mockBookDetailServices({ authenticated: true, addItemResult: cartWithBook })
    const user = userEvent.setup()

    await screen.findByText(book.title)
    await waitFor(() => expect(cartService.getCart).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Mua ngay' }))

    expect(addItem).toHaveBeenCalledWith(book.id, 1)
    await screen.findByRole('heading', { name: /Giỏ hàng mua sắm/ })
    expect(await screen.findByText(book.title)).toBeInTheDocument()
    expect(localStorage.getItem('guestCart')).toBeNull()
  })

  it('stays on the book page and shows an error if adding to the account cart fails', async () => {
    localStorage.setItem('accessToken', 'test-access-token')
    sessionStorage.setItem('accessToken', 'test-access-token')
    localStorage.setItem('user', JSON.stringify({ id: 'customer-1', role: 'Customer', fullName: 'Test Customer' }))

    mockBookDetailServices({ authenticated: true, addItemError: new Error('Vượt quá tồn kho') })
    const user = userEvent.setup()

    await screen.findByText(book.title)
    await waitFor(() => expect(cartService.getCart).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Mua ngay' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Vượt quá tồn kho')
    expect(screen.getByRole('button', { name: 'Mua ngay' })).toBeInTheDocument()
    expect(window.location.search).toContain(`bookId=${book.id}`)
  })
})
