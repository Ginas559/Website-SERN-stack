import { describe, expect, it, vi } from 'vitest'

const axiosClientMock = vi.hoisted(() => ({
  post: vi.fn(),
}))

vi.mock('../services/axiosClient', () => ({
  default: axiosClientMock,
}))

import bookService from '../services/bookService'

describe('bookService semantic search', () => {
  it('posts the payload and cancellation config to the semantic endpoint', async () => {
    const payload = { query: 'tìm sách', topK: 5 }
    const config = { signal: new AbortController().signal }
    axiosClientMock.post.mockResolvedValue({ books: [] })

    await bookService.semanticSearch(payload, config)

    expect(axiosClientMock.post).toHaveBeenCalledWith(
      '/books/semantic-search',
      payload,
      config
    )
  })
})
