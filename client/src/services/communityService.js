import axiosClient from './axiosClient'
import { createImageUploadRequest } from '../utils/imageUpload'

function unwrapResponse(response) {
  return response?.data ?? response
}

const communityService = {
  getPosts: async ({
    page = 1,
    limit = 10,
    topic = 'ALL',
    search = '',
    sort = 'newest',
    scope = 'all',
    authorId = '',
  } = {}) => {
    const params = { page, limit, topic, search, sort, scope }
    if (authorId) params.authorId = authorId
    return unwrapResponse(await axiosClient.get('/community/posts', { params }))
  },
  getHighlights: async () => unwrapResponse(
    await axiosClient.get('/community/highlights')
  ),
  getMemberProfile: async (userId) => unwrapResponse(
    await axiosClient.get(`/community/members/${encodeURIComponent(userId)}`)
  ),
  createPost: async ({ topic, content, bookId = null, imageFile = null }) => {
    if (imageFile) {
      const { data, config } = createImageUploadRequest({ topic, content, bookId }, imageFile)
      return unwrapResponse(await axiosClient.post('/community/posts', data, config))
    }
    return unwrapResponse(await axiosClient.post('/community/posts', { topic, content, bookId }))
  },
  updatePost: async (postId, { topic, content, bookId, removeImage = false, imageFile = null }) => {
    if (imageFile) {
      const { data, config } = createImageUploadRequest({ topic, content, bookId, removeImage }, imageFile)
      return unwrapResponse(
        await axiosClient.patch(`/community/posts/${encodeURIComponent(postId)}`, data, config)
      )
    }
    return unwrapResponse(
      await axiosClient.patch(`/community/posts/${encodeURIComponent(postId)}`, { topic, content, bookId, removeImage })
    )
  },
  deletePost: async (postId) => unwrapResponse(
    await axiosClient.delete(`/community/posts/${encodeURIComponent(postId)}`)
  ),
  toggleLike: async (postId) => unwrapResponse(
    await axiosClient.post(`/community/posts/${encodeURIComponent(postId)}/like`)
  ),
  getComments: async (postId, { page = 1, limit = 20 } = {}) => unwrapResponse(
    await axiosClient.get(`/community/posts/${encodeURIComponent(postId)}/comments`, { params: { page, limit } })
  ),
  createComment: async (postId, { content }) => unwrapResponse(
    await axiosClient.post(`/community/posts/${encodeURIComponent(postId)}/comments`, { content })
  ),
  deleteComment: async (commentId) => unwrapResponse(
    await axiosClient.delete(`/community/comments/${encodeURIComponent(commentId)}`)
  ),
}

export default communityService
