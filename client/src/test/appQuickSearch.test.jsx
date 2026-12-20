import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import App from '../App'
import store from '../store'
import { invalidateBooks } from '../store/slices/bookSlice'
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

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState({}, document.title, '/')
})

describe('App header quick search', () => {
  beforeEach(() => {
    window.history.replaceState({}, document.title, '/?tab=books')
  })

  it('refreshes public book prices while the storefront tab remains open', async () => {
    const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    try {
      const getBooks = vi.spyOn(bookService, 'getAll').mockResolvedValue({
        books: [], total: 0, page: 1, limit: 8, totalPages: 1,
      })
      vi.spyOn(categoryService, 'getPublicAll').mockResolvedValue([])
      const setIntervalSpy = vi.spyOn(window, 'setInterval')
      store.dispatch(invalidateBooks())
      render(<Provider store={store}><App /></Provider>)
      await waitFor(() => expect(getBooks).toHaveBeenCalled())
      await waitFor(() => expect(store.getState().books.booksQueryKey).not.toBeNull())
      const refresh = setIntervalSpy.mock.calls.filter(([, delay]) => delay === 15000).at(-1)?.[0]
      expect(refresh).toBeTypeOf('function')
      getBooks.mockClear()
      await waitFor(() => expect(store.getState().books.clientBooksRequestId).toBeNull())
      act(() => refresh())
      await waitFor(() => expect(getBooks).toHaveBeenCalledTimes(1))
      setIntervalSpy.mockRestore()
    } finally {
      if (visibility) Object.defineProperty(document, 'visibilityState', visibility)
      else delete document.visibilityState
    }
  })

  it('applies the submitted search term to the public books API query', async () => {
    store.dispatch(invalidateBooks())
    const getBooks = vi.spyOn(bookService, 'getAll').mockResolvedValue({
      books: [],
      total: 0,
      page: 1,
      limit: 8,
      totalPages: 1,
    })
    vi.spyOn(categoryService, 'getPublicAll').mockResolvedValue([])
    const user = userEvent.setup()

    render(
      <Provider store={store}>
        <App />
      </Provider>
    )

    await waitFor(() => expect(getBooks).toHaveBeenCalled())
    getBooks.mockClear()

    await user.type(screen.getByPlaceholderText('Tìm kiếm sách, tác giả, thể loại...'), 'Dune')
    await user.click(screen.getByRole('button', { name: /Tìm kiếm/ }))

    await waitFor(() => {
      expect(getBooks).toHaveBeenCalledWith(expect.objectContaining({ search: 'Dune' }))
    })
  })
})
