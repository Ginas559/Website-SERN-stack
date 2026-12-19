import { afterEach, describe, expect, it, vi } from 'vitest'
import axiosClient from '../services/axiosClient'
import communityService from '../services/communityService'

vi.mock('../services/axiosClient', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

afterEach(() => {
  vi.clearAllMocks()
})

function makeImageFile() {
  return new File([new Uint8Array([0x89, 0x50, 0x4E, 0x47])], 'a.png', { type: 'image/png' })
}

describe('communityService', () => {
  it('queries posts with default filters and unwraps the success envelope', async () => {
    const data = { posts: [{ id: 1 }], total: 1, page: 1, limit: 10, totalPages: 1 }
    axiosClient.get.mockResolvedValue({ status: 'success', data })

    await expect(communityService.getPosts()).resolves.toEqual(data)
    expect(axiosClient.get).toHaveBeenCalledWith('/community/posts', {
      params: { page: 1, limit: 10, topic: 'ALL', search: '', sort: 'newest', scope: 'all' },
    })

    axiosClient.get.mockClear()
    await communityService.getPosts({ page: 3, topic: 'QA', search: 'dune', sort: 'trending', scope: 'mine' })
    expect(axiosClient.get).toHaveBeenCalledWith('/community/posts', {
      params: { page: 3, limit: 10, topic: 'QA', search: 'dune', sort: 'trending', scope: 'mine' },
    })
  })

  it('fetches highlights from the public endpoint', async () => {
    const data = { topics: [], topMembers: [], featuredPost: null }
    axiosClient.get.mockResolvedValue({ status: 'success', data })

    await expect(communityService.getHighlights()).resolves.toEqual(data)
    expect(axiosClient.get).toHaveBeenCalledWith('/community/highlights')
  })

  it('fetches member profiles with an encoded user id', async () => {
    const data = { id: 'u1', fullName: 'A', username: 'a', postCount: 2, totalLikes: 5, totalComments: 1 }
    axiosClient.get.mockResolvedValue({ status: 'success', data })

    await expect(communityService.getMemberProfile('u/1')).resolves.toEqual(data)
    expect(axiosClient.get).toHaveBeenCalledWith('/community/members/u%2F1')
  })

  it('omits authorId when empty and attaches it when filtering posts by member', async () => {
    axiosClient.get.mockResolvedValue({ status: 'success', data: { posts: [], total: 0 } })

    await communityService.getPosts({ authorId: '' })
    expect(axiosClient.get).toHaveBeenCalledWith('/community/posts', {
      params: { page: 1, limit: 10, topic: 'ALL', search: '', sort: 'newest', scope: 'all' },
    })

    axiosClient.get.mockClear()
    await communityService.getPosts({ authorId: 'member-9' })
    expect(axiosClient.get).toHaveBeenCalledWith('/community/posts', {
      params: { page: 1, limit: 10, topic: 'ALL', search: '', sort: 'newest', scope: 'all', authorId: 'member-9' },
    })
  })

  it('creates a post as JSON without an image file', async () => {
    const post = { id: 2 }
    axiosClient.post.mockResolvedValue({ status: 'success', data: post })

    await expect(communityService.createPost({ topic: 'GENERAL', content: 'Chào cộng đồng' })).resolves.toEqual(post)
    expect(axiosClient.post).toHaveBeenCalledWith('/community/posts', {
      topic: 'GENERAL',
      content: 'Chào cộng đồng',
      bookId: null,
    })
  })

  it('creates a post as multipart FormData when an image file is attached', async () => {
    const post = { id: 3 }
    axiosClient.post.mockResolvedValue({ status: 'success', data: post })
    const imageFile = makeImageFile()

    await communityService.createPost({ topic: 'BOOK_REVIEW', content: 'Kèm ảnh', bookId: 5, imageFile })

    const [url, body, config] = axiosClient.post.mock.calls[0]
    expect(url).toBe('/community/posts')
    expect(body).toBeInstanceOf(FormData)
    expect(JSON.parse(body.get('payload'))).toEqual({ topic: 'BOOK_REVIEW', content: 'Kèm ảnh', bookId: 5 })
    expect(body.get('imageFile')).toBe(imageFile)
    expect(config).toEqual({ headers: { 'Content-Type': 'multipart/form-data' } })
  })

  it('updates a post as JSON with removeImage flag and encoded id', async () => {
    const post = { id: 4 }
    axiosClient.patch.mockResolvedValue({ status: 'success', data: post })

    await communityService.updatePost('7/8', { topic: 'QA', content: 'Sửa', bookId: null, removeImage: true })

    expect(axiosClient.patch).toHaveBeenCalledWith('/community/posts/7%2F8', {
      topic: 'QA',
      content: 'Sửa',
      bookId: null,
      removeImage: true,
    })
  })

  it('updates a post as multipart FormData when replacing the image', async () => {
    const post = { id: 5 }
    axiosClient.patch.mockResolvedValue({ status: 'success', data: post })
    const imageFile = makeImageFile()

    await communityService.updatePost(9, { content: 'Đổi ảnh', bookId: 1, imageFile })

    const [url, body, config] = axiosClient.patch.mock.calls[0]
    expect(url).toBe('/community/posts/9')
    expect(body).toBeInstanceOf(FormData)
    expect(JSON.parse(body.get('payload'))).toEqual({ content: 'Đổi ảnh', bookId: 1, removeImage: false })
    expect(body.get('imageFile')).toBe(imageFile)
    expect(config).toEqual({ headers: { 'Content-Type': 'multipart/form-data' } })
  })

  it('routes delete, like and comment endpoints', async () => {
    axiosClient.delete.mockResolvedValue({ status: 'success', data: { deleted: true, postId: 6 } })
    await expect(communityService.deletePost(6)).resolves.toEqual({ deleted: true, postId: 6 })
    expect(axiosClient.delete).toHaveBeenCalledWith('/community/posts/6')

    axiosClient.post.mockResolvedValue({ status: 'success', data: { postId: 6, liked: true, likeCount: 2 } })
    await expect(communityService.toggleLike(6)).resolves.toEqual({ postId: 6, liked: true, likeCount: 2 })
    expect(axiosClient.post).toHaveBeenCalledWith('/community/posts/6/like')

    axiosClient.get.mockResolvedValue({ status: 'success', data: { comments: [], total: 0, page: 2, limit: 20, totalPages: 0 } })
    await communityService.getComments('a/b', { page: 2 })
    expect(axiosClient.get).toHaveBeenCalledWith('/community/posts/a%2Fb/comments', { params: { page: 2, limit: 20 } })

    axiosClient.post.mockResolvedValue({ status: 'success', data: { id: 11 } })
    await expect(communityService.createComment(6, { content: 'Bình luận' })).resolves.toEqual({ id: 11 })
    expect(axiosClient.post).toHaveBeenCalledWith('/community/posts/6/comments', { content: 'Bình luận' })

    axiosClient.delete.mockResolvedValue({ status: 'success', data: { deleted: true, commentId: 11 } })
    await expect(communityService.deleteComment(11)).resolves.toEqual({ deleted: true, commentId: 11 })
    expect(axiosClient.delete).toHaveBeenCalledWith('/community/comments/11')
  })
})
