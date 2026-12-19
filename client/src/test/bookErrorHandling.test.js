import { beforeEach, describe, expect, it, vi } from 'vitest'
import { configureStore } from '@reduxjs/toolkit'
import bookReducer, { createBook, updateBook } from '../store/slices/bookSlice'

const bookServiceMock = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
}))

vi.mock('../services/bookService', () => ({
  default: bookServiceMock,
}))

function makeStore() {
  return configureStore({
    reducer: {
      books: bookReducer,
    },
  })
}

describe('book thunk error handling', () => {
  beforeEach(() => {
    bookServiceMock.create.mockReset()
    bookServiceMock.update.mockReset()
  })

  it('preserves backend create-book message through unwrap', async () => {
    bookServiceMock.create.mockRejectedValue({
      response: { status: 409, data: { message: 'ISBN này đã được gán cho một ấn phẩm đang kinh doanh.' } },
      message: 'Request failed',
    })
    const store = makeStore()

    await expect(store.dispatch(createBook({
      title: 'Sách',
      author: 'Tác giả',
      isbn: '9780132350884',
      publisher: 'NXB',
      price: 100000,
    })).unwrap()).rejects.toEqual({
      message: 'ISBN này đã được gán cho một ấn phẩm đang kinh doanh.',
      status: 409,
    })
  })

  it('preserves backend update-book message through unwrap', async () => {
    bookServiceMock.update.mockRejectedValue({
      response: { status: 409, data: { message: 'ISBN này đã được gán cho một ấn phẩm đang kinh doanh.' } },
      message: 'Request failed',
    })
    const store = makeStore()

    await expect(store.dispatch(updateBook({
      id: 41,
      data: { isbn: '9780132350884' },
    })).unwrap()).rejects.toEqual({
      message: 'ISBN này đã được gán cho một ấn phẩm đang kinh doanh.',
      status: 409,
    })
  })

  it('returns a fallback payload when create rejects without a usable message', async () => {
    bookServiceMock.create.mockRejectedValue({})
    const store = makeStore()

    await expect(store.dispatch(createBook({})).unwrap()).rejects.toEqual({
      message: 'Không thể lưu ấn phẩm.',
      status: undefined,
    })
  })

  it('preserves backend validation message and status through unwrap', async () => {
    bookServiceMock.create.mockRejectedValue({
      response: {
        status: 400,
        data: {
          message: 'Dữ liệu không hợp lệ.',
          errors: [{ field: 'price', message: 'Giá bán sách phải lớn hơn 0.' }],
        },
      },
      message: 'Request failed',
    })
    const store = makeStore()

    await expect(store.dispatch(createBook({
      title: 'Sách',
      price: 0,
    })).unwrap()).rejects.toEqual({
      message: 'Dữ liệu không hợp lệ.',
      status: 400,
    })
  })
})
