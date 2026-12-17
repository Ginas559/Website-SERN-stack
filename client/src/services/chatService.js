import axiosClient from './axiosClient'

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
  sendMessage: async (conversationId, { content, clientMessageId = createClientMessageId() }) => unwrapResponse(
    await axiosClient.post(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      { content, clientMessageId }
    )
  ),
}

export default chatService
