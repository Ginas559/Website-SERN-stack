import { afterEach, describe, expect, it, vi } from 'vitest'
import axiosClient from '../services/axiosClient'
import chatService, { createClientMessageId } from '../services/chatService'

vi.mock('../services/axiosClient', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}))

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('chatService', () => {
  it('uses the Chat endpoints and unwraps the axiosClient response envelope', async () => {
    const result = { conversation: { id: 12 }, created: true }
    axiosClient.post.mockResolvedValue({ status: 'success', data: result })

    await expect(chatService.openBranchConversation(7)).resolves.toEqual(result)
    expect(axiosClient.post).toHaveBeenCalledWith('/chat/branches/7/conversations')

    const history = { messages: [], nextBeforeId: null, hasMore: false }
    axiosClient.get.mockResolvedValue({ status: 'success', data: history })
    await expect(chatService.getMessages(12, { limit: 30 })).resolves.toEqual(history)
    expect(axiosClient.get).toHaveBeenCalledWith('/chat/conversations/12/messages', {
      params: { limit: 30 },
    })
  })

  it('passes the beforeId cursor and builds send/read requests using the API contract', async () => {
    axiosClient.post.mockResolvedValue({ status: 'success', data: { conversation: { id: 21 } } })
    await chatService.openDirectConversation('manager-id')
    expect(axiosClient.post).toHaveBeenCalledWith('/chat/direct-conversations', {
      targetUserId: 'manager-id',
    })

    axiosClient.get.mockResolvedValue({ status: 'success', data: { items: [] } })
    await chatService.getBranchManagers()
    expect(axiosClient.get).toHaveBeenCalledWith('/chat/managers')

    await chatService.getChatAdmins()
    expect(axiosClient.get).toHaveBeenCalledWith('/chat/admins')

    axiosClient.get.mockResolvedValue({ status: 'success', data: { messages: [] } })
    await chatService.getMessages(12, { beforeId: 25, limit: 10 })
    expect(axiosClient.get).toHaveBeenCalledWith('/chat/conversations/12/messages', {
      params: { limit: 10, beforeId: 25 },
    })

    axiosClient.patch.mockResolvedValue({ status: 'success', data: { conversationId: 12 } })
    await chatService.markRead(12)
    expect(axiosClient.patch).toHaveBeenCalledWith('/chat/conversations/12/read')

    axiosClient.get.mockResolvedValue({ status: 'success', data: { items: [] } })
    await chatService.getConversations({ page: 2, limit: 15 })
    expect(axiosClient.get).toHaveBeenCalledWith('/chat/conversations', {
      params: { page: 2, limit: 15 },
    })
  })

  it('generates a UUID clientMessageId and propagates API errors unchanged', async () => {
    const clientMessageId = '8d8f8a11-e310-4867-a56b-655276ac41c9'
    vi.stubGlobal('crypto', { randomUUID: vi.fn(() => clientMessageId) })
    expect(createClientMessageId()).toBe(clientMessageId)

    axiosClient.post.mockResolvedValue({ status: 'success', data: { created: true } })
    await chatService.sendMessage(12, { content: 'Xin chào' })
    expect(axiosClient.post).toHaveBeenCalledWith('/chat/conversations/12/messages', {
      content: 'Xin chào',
      clientMessageId,
    })

    const conflict = Object.assign(new Error('Conflict'), {
      response: { status: 409, data: { code: 'CHAT_IDEMPOTENCY_CONFLICT' } },
    })
    axiosClient.post.mockRejectedValueOnce(conflict)
    await expect(chatService.sendMessage(12, {
      content: 'Nội dung khác',
      clientMessageId,
    })).rejects.toBe(conflict)
  })
})
