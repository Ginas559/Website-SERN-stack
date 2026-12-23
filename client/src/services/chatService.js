import axiosClient from './axiosClient'
import { createImageUploadRequest } from '../utils/imageUpload'

function unwrapResponse(response) {
  return response?.data ?? response
}

export function createClientMessageId() {
  if (typeof globalThis.crypto?.randomUUID !== 'function') {
    throw new Error('Trình duyệt không hỗ trợ tạo mã tin nhắn an toàn.')
  }
  return globalThis.crypto.randomUUID()
}

const chatService = {
  openBranchConversation: async (branchId) => unwrapResponse(
    await axiosClient.post(`/chat/branches/${encodeURIComponent(branchId)}/conversations`)
  ),
  openDirectConversation: async (targetUserId) => unwrapResponse(
    await axiosClient.post('/chat/direct-conversations', { targetUserId })
  ),
  getBranchManagers: async () => unwrapResponse(
    await axiosClient.get('/chat/managers')
  ),
  getChatAdmins: async () => unwrapResponse(
    await axiosClient.get('/chat/admins')
  ),
  getContacts: async () => unwrapResponse(
    await axiosClient.get('/chat/contacts')
  ),
  createGroupConversation: async ({ name, memberIds }) => unwrapResponse(
    await axiosClient.post('/chat/groups', { name, memberIds })
  ),
  getGroupMembers: async (conversationId) => unwrapResponse(
    await axiosClient.get(`/chat/conversations/${encodeURIComponent(conversationId)}/members`)
  ),
  addGroupMembers: async (conversationId, memberIds) => unwrapResponse(
    await axiosClient.post(`/chat/conversations/${encodeURIComponent(conversationId)}/members`, { memberIds })
  ),
  getConversations: async ({ page = 1, limit = 30 } = {}) => unwrapResponse(
    await axiosClient.get('/chat/conversations', { params: { page, limit } })
  ),
  getMessages: async (conversationId, { beforeId, limit = 30 } = {}) => {
    const params = { limit }
    if (beforeId !== undefined && beforeId !== null) params.beforeId = beforeId
    return unwrapResponse(
      await axiosClient.get(`/chat/conversations/${encodeURIComponent(conversationId)}/messages`, { params })
    )
  },
  markRead: async (conversationId) => unwrapResponse(
    await axiosClient.patch(`/chat/conversations/${encodeURIComponent(conversationId)}/read`)
  ),
  sendMessage: async (conversationId, { content = '', clientMessageId = createClientMessageId(), imageFile = null }) => {
    if (imageFile) {
      const { data, config } = createImageUploadRequest({ content, clientMessageId }, imageFile)
      return unwrapResponse(
        await axiosClient.post(
          `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
          data,
          config
        )
      )
    }
    return unwrapResponse(
      await axiosClient.post(
        `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
        { content, clientMessageId }
      )
    )
  },
}

export default chatService
