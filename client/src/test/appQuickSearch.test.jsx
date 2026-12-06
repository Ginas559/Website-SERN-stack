import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import App from '../App'
import store from '../store'
import bookService from '../services/bookService'
import categoryService from '../services/categoryService'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState({}, document.title, '/')
})

describe('App header quick search', () => {
  it('applies the submitted search term to the public books API query', async () => {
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
