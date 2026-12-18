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

  it('uploads an image message as multipart through the shared request builder', async () => {
    const imageFile = new File([new Uint8Array([0x89, 0x50, 0x4E, 0x47])], 'photo.png', {
      type: 'image/png',
    })
    axiosClient.post.mockResolvedValue({ status: 'success', data: { created: true } })

    await chatService.sendMessage(12, {
      content: 'Còn sách không?',
      clientMessageId: 'b7d9e2f4-1a2b-4c3d-9e8f-0a1b2c3d4e5f',
      imageFile,
    })

    expect(axiosClient.post).toHaveBeenCalledTimes(1)
    const [url, data, config] = axiosClient.post.mock.calls[0]
    expect(url).toBe('/chat/conversations/12/messages')
    expect(data).toBeInstanceOf(FormData)
    expect(JSON.parse(data.get('payload'))).toEqual({
      content: 'Còn sách không?',
      clientMessageId: 'b7d9e2f4-1a2b-4c3d-9e8f-0a1b2c3d4e5f',
    })
    expect(data.get('imageFile')).toBe(imageFile)
    expect(config).toEqual({ headers: { 'Content-Type': 'multipart/form-data' } })
  })

  it('keeps the JSON body request when imageFile is absent or null', async () => {
    axiosClient.post.mockResolvedValue({ status: 'success', data: { created: true } })

    await chatService.sendMessage(12, {
      content: 'Tin nhắn chữ',
      clientMessageId: 'a1a2a3a4-b5b6-c7c8-d9e0-f1f2f3f4f5f6',
      imageFile: null,
    })

    expect(axiosClient.post).toHaveBeenCalledWith('/chat/conversations/12/messages', {
      content: 'Tin nhắn chữ',
      clientMessageId: 'a1a2a3a4-b5b6-c7c8-d9e0-f1f2f3f4f5f6',
    })
    expect(axiosClient.post.mock.calls[0]).toHaveLength(2)
  })
})
